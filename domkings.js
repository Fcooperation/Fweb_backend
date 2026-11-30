import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { v2 as cloudinary } from "cloudinary";
import crypto from "crypto";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

/* =========================
   CLOUDINARY IMAGE UPLOAD
========================= */

function uploadToCloudinary(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "image",
        transformation: [
          { width: 1600, height: 1600, crop: "limit" },
          { quality: "auto" }
        ]
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(result);
      }
    );

    stream.end(buffer);
  });
}

/* =========================
   PAYSTACK SETTINGS
========================= */

const PAYSTACK_SECRET_KEY =
  process.env.PAYSTACK_SECRET_KEY;

const PAYSTACK_BASE_URL =
  process.env.PAYSTACK_BASE_URL ||
  "https://api.paystack.co";

const DOMKINGS_CALLBACK_URL =
  process.env.DOMKINGS_CALLBACK_URL;

// Fixed DOMKINGS service charges.
function getDomkingsServiceFee(productTotal) {
  if (productTotal < 10000) {
    return 50;
  }

  if (productTotal < 100000) {
    return 100;
  }

  return 300;
}


/* =========================
   DELIVERY FEE CALCULATOR
========================= */

// Lagos delivery areas.
// Add more verified Lagos neighbourhoods here if needed.
const LAGOS_AREAS = [
  "lagos",
  "ojo",
  "alaba",
  "ikeja",
  "lekki",
  "ajah",
  "ikoyi",
  "victoria island",
  "surulere",
  "yaba",
  "mushin",
  "apapa",
  "ikorodu",
  "oshodi",
  "isolo",
  "ikeja",
  "agege",
  "badagry",
  "epe",
  "amuwo odofin",
  "festac",
  "ajah",
  "iyana ipaja",
  "gbagada",
  "maryland",
  "ketu",
  "magodo",
  "berger"
];

function calculateDomkingsDeliveryFee(
  deliveryLocation,
  productType,
  quantity
) {
  const location = String(
    deliveryLocation || ""
  ).trim().toLowerCase();

  if (!location) {
    throw new Error(
      "Please set a delivery location before payment."
    );
  }

  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  ) {
    throw new Error("Invalid order quantity.");
  }

  /*
    Shop pickup:
    The customer's saved location must identify
    the DOMKINGS shop address.
  */

  if (
    location.includes("shop12 oseni plaza")
  ) {
    return 0;
  }

  /*
    Confirm that the destination is in Lagos.
    Unknown destinations are rejected instead
    of receiving an invented delivery fee.
  */

  const isLagos = LAGOS_AREAS.some(area =>
    location.includes(area)
  );

  if (!isLagos) {
    throw new Error(
      "We cannot calculate delivery for this location yet. Please contact DOMKINGS to confirm the delivery fee."
    );
  }

  /* POWERBANK DELIVERY PRICES */

  if (productType === "powerbank") {
    if (quantity <= 5) return 2000;
    if (quantity <= 10) return 3000;
    if (quantity <= 20) return 4500;
    if (quantity <= 25) return 6000;

    return 8000;
  }

  /* CHARGER DELIVERY PRICES */

  if (productType === "charger") {
    if (quantity <= 10) return 1500;
    if (quantity <= 20) return 2000;

    return 3000;
  }

  throw new Error(
    "Unable to calculate delivery for this product type."
  );
}

/* =========================
   PAYMENT AMOUNT CALCULATOR
========================= */

function calculateDomkingsPayment(
  productTotal,
  deliveryFee
) {
  const serviceFee =
    getDomkingsServiceFee(productTotal);

  const customerTotal =
    productTotal + deliveryFee + serviceFee;

  return {
    productTotal,
    deliveryFee,
    serviceFee,
    customerTotal
  };
}


/* =========================
   DOMKINGS
========================= */

export default async function domkings(req, res) {
  try {
    const { action } = req.body;

    /* =========================
       LOAD PRODUCTS
       EXISTING RETRIEVAL LOGIC
    ========================= */

    if (action === "load_products") {
      const page = Math.max(
        1,
        parseInt(req.body.page, 10) || 1
      );

      const limit = Math.min(
        20,
        Math.max(1, parseInt(req.body.limit, 10) || 20)
      );

      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const { data, error, count } = await supabase
        .from("domkings_products")
        .select("*", { count: "exact" })
        .eq("is_available", true)
        .order("created_at", { ascending: false })
        .range(from, to);

      if (error) {
        console.error("DOMKINGS product retrieval error:", error);

        return res.status(500).json({
          success: false,
          message: "Unable to load products."
        });
      }

      const products = data.map(product => ({
        id: product.id,
        name: product.name,
        description: product.description,
        type: product.type,
        chargerType: product.charger_type,
        price: product.price,
        image: product.image_url,
        image_url: product.image_url,
        stock_quantity: product.stock_quantity,
        brand: product.brand,
        capacity: product.capacity,
        color: product.color
      }));

      return res.json({
        success: true,
        products,
        pagination: {
          page,
          limit,
          total: count || 0,
          totalPages: Math.max(
            1,
            Math.ceil((count || 0) / limit)
          )
        }
      });
    }

    /* =========================
       ADD PRODUCT
    ========================= */

    if (action === "add_product") {
      const {
        name,
        description,
        type,
        charger_type,
        price,
        stock_quantity,
        brand,
        capacity,
        color
      } = req.body;

      if (
        !name ||
        !type ||
        price === undefined ||
        !req.file
      ) {
        return res.status(400).json({
          success: false,
          message: "Please provide the required product details and image."
        });
      }

      if (!["powerbank", "charger"].includes(type)) {
        return res.status(400).json({
          success: false,
          message: "Invalid product type."
        });
      }

      if (
        type === "charger" &&
        !["cord", "complete", "head"].includes(charger_type)
      ) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid charger type."
        });
      }

      if (
        type === "powerbank" &&
        charger_type
      ) {
        return res.status(400).json({
          success: false,
          message: "Power banks cannot have a charger type."
        });
      }

      const parsedPrice = Number(price);
      const parsedStock = Number(stock_quantity || 0);

      if (
        !Number.isFinite(parsedPrice) ||
        parsedPrice < 0 ||
        !Number.isInteger(parsedStock) ||
        parsedStock < 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid price or stock quantity."
        });
      }

      const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
      ];

      if (!allowedTypes.includes(req.file.mimetype)) {
        return res.status(400).json({
          success: false,
          message: "Only JPG, PNG and WEBP images are allowed."
        });
      }

      /* Upload image */

      const uploadedImage = await uploadToCloudinary(
        req.file.buffer
      );

      /* Save product and image URL in Supabase */

      const { data, error } = await supabase
        .from("domkings_products")
        .insert({
          name: name.trim(),
          description: description || null,
          type,
          charger_type: type === "charger" ? charger_type : null,
          price: parsedPrice,
          stock_quantity: parsedStock,
          brand: brand || null,
          capacity: capacity || null,
          color: color || null,
          image_url: uploadedImage.secure_url
        })
        .select()
        .single();

      if (error) {
        console.error("DOMKINGS Supabase insert error:", error);

        if (uploadedImage.public_id) {
          await cloudinary.uploader.destroy(
            uploadedImage.public_id
          );
        }

        return res.status(500).json({
          success: false,
          message: "Image uploaded, but product could not be saved."
        });
      }

      return res.status(201).json({
        success: true,
        message: "Product added successfully.",
        product: data
      });
    }

    /* =========================
       ORDER PRODUCT
    ========================= */

    if (action === "order_products") {
      const accountId = String(
        req.body.account_id ?? ""
      ).trim();

      const productId = Number(req.body.product_id);
      const quantity = Number(req.body.quantity);

      if (
  !Number.isSafeInteger(quantity) ||
  quantity < 1 ||
  quantity > 1000
) {
  return res.status(400).json({
    success: false,
    message: "Please select a valid quantity."
  });
      }

      if (!accountId) {
        return res.status(400).json({
          success: false,
          message: "Please sign in before placing an order."
        });
      }

      if (
        !Number.isSafeInteger(productId) ||
        productId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid product ID."
        });
      }

      const { data, error } = await supabase.rpc(
  "create_domkings_order",
  {
    p_account_id: accountId,
    p_product_id: productId,
    p_quantity: quantity
  }
);

      if (error) {
        console.error("DOMKINGS order error:", error);

        const message = error.message || "";

        if (
          message.includes("out of stock") ||
          message.includes("unavailable") ||
          message.includes("Product not found")
        ) {
          return res.status(400).json({
            success: false,
            message
          });
        }

        return res.status(500).json({
          success: false,
          message: "Unable to place your order. Please try again."
        });
      }

      return res.status(201).json({
        success: true,
        message: "Your order has been placed successfully.",
        order: data
      });
    }

        /* =========================
       RETRIEVE ORDERS
    ========================= */

    if (action === "retrieve_orders") {
      const accountId = String(
        req.body.account_id ?? ""
      ).trim();

      const page = Math.max(
        1,
        parseInt(req.body.page, 10) || 1
      );

      const limit = Math.min(
        20,
        Math.max(1, parseInt(req.body.limit, 10) || 20)
      );

      if (!accountId) {
        return res.status(400).json({
          success: false,
          message: "Please sign in to view your orders."
        });
      }

      const from = (page - 1) * limit;

      /*
        Fetch one extra order to determine
        whether another page exists.
      */

      const to = from + limit;

      const { data, error } = await supabase
        .from("domkings_orders")
        .select("*")
        .eq("account_id", accountId)
        .order("created_at", { ascending: false })
        .range(from, to);

      if (error) {
        console.error(
          "DOMKINGS order retrieval error:",
          error
        );

        return res.status(500).json({
          success: false,
          message: "Unable to retrieve your orders."
        });
      }

      const hasMore = data.length > limit;

      const orders = data
  .slice(0, limit)
  .map(order => ({
    id: order.id,
    product_id: order.product_id,
    product_name: order.product_name,
    product_image: order.product_image,
    unit_price: order.unit_price,
    quantity: order.quantity,
    status: order.status,
    payment_status: order.payment_status,
    delivery_location: order.delivery_location,
    delivery_fee: order.delivery_fee,
    created_at: order.created_at,
    updated_at: order.updated_at
  }));

      return res.json({
        success: true,
        orders,
        pagination: {
          page,
          limit,
          has_more: hasMore
        }
      });
    }

    /* =========================
   COMPLETE ORDER - INITIALIZE PAYMENT
========================= */

if (action === "complete_order") {
  const accountId = String(
    req.body.account_id ?? ""
  ).trim();

  const orderId = Number(req.body.order_id);

  const email = String(
    req.body.email ?? ""
  ).trim();

  if (!accountId || !Number.isSafeInteger(orderId) || orderId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid order details."
    });
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      success: false,
      message: "A valid email address is required for payment."
    });
  }

  if (!PAYSTACK_SECRET_KEY) {
    throw new Error("Paystack secret key is not configured.");
  }

  if (!DOMKINGS_CALLBACK_URL) {
    throw new Error("DOMKINGS callback URL is not configured.");
  }

  // Retrieve the order from the database.
  const { data: order, error: orderError } = await supabase
    .from("domkings_orders")
    .select("*")
    .eq("id", orderId)
    .eq("account_id", accountId)
    .maybeSingle();

  if (orderError) {
    throw orderError;
  }

  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Order not found."
    });
  }

  if (
    order.status === "cancelled" ||
    order.status === "completed"
  ) {
    return res.status(400).json({
      success: false,
      message: "This order cannot be paid for."
    });
  }

  if (order.payment_status === "paid") {
    return res.status(400).json({
      success: false,
      message: "This order has already been paid for."
    });
  }

  const productTotal = Math.round(
    Number(order.unit_price) * Number(order.quantity)
  );

  if (
    !Number.isSafeInteger(productTotal) ||
    productTotal <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid order amount."
    });
  }

  const payment = calculateDomkingsPayment(
    productTotal
  );

  const reference =
  `DK_${Date.now()}_${crypto
    .randomBytes(6)
    .toString("hex")}`;

  // Save payment details before contacting Paystack.
  const { error: updateError } = await supabase
    .from("domkings_orders")
    .update({
      payment_reference: reference,
      payment_status: "pending",
      payment_amount: payment.customerTotal,
      service_fee: payment.serviceFee,
      paystack_fee: payment.paystackFee
    })
    .eq("id", order.id)
    .eq("account_id", accountId);

  if (updateError) {
    throw updateError;
  }

  let paystackResponse;

  try {
    paystackResponse = await fetch(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email,
          amount: payment.customerTotal * 100,
          currency: "NGN",
          reference,
          callback_url: DOMKINGS_CALLBACK_URL,
          metadata: {
            domkings_order_id: order.id,
            domkings_account_id: accountId,
            product_name: order.product_name,
            product_id: order.product_id,
            product_total: payment.productTotal,
            service_fee: payment.serviceFee,
            paystack_fee: payment.paystackFee
          }
        })
      }
    );
  } catch (error) {
    console.error("Paystack connection error:", error);

    return res.status(502).json({
      success: false,
      message: "Could not contact Paystack. Please try again."
    });
  }

  const paystackData = await paystackResponse.json();

  if (
    !paystackResponse.ok ||
    !paystackData.status ||
    !paystackData.data?.authorization_url
  ) {
    console.error("Paystack initialization error:", paystackData);

    await supabase
      .from("domkings_orders")

/* =========================
   COMPLETE ORDER
   INITIALIZE PAYMENT
   WITH DELIVERY FEE
========================= */

if (action === "complete_order") {
  const accountId = String(
    req.body.account_id ?? ""
  ).trim();

  const orderId = Number(req.body.order_id);

  const email = String(
    req.body.email ?? ""
  ).trim();

  if (
    !accountId ||
    !Number.isSafeInteger(orderId) ||
    orderId <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid order details."
    });
  }

  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid email address is required."
    });
  }

  if (!PAYSTACK_SECRET_KEY) {
    throw new Error(
      "Paystack secret key is not configured."
    );
  }

  if (!DOMKINGS_CALLBACK_URL) {
    throw new Error(
      "DOMKINGS callback URL is not configured."
    );
  }

  // Retrieve this customer's specific order.
  const { data: order, error: orderError } =
    await supabase
      .from("domkings_orders")
      .select("*")
      .eq("id", orderId)
      .eq("account_id", accountId)
      .maybeSingle();

  if (orderError) {
    throw orderError;
  }

  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Order not found."
    });
  }

  if (
    order.status === "cancelled" ||
    order.status === "completed"
  ) {
    return res.status(400).json({
      success: false,
      message: "This order cannot be paid for."
    });
  }

  if (order.payment_status === "paid") {
    return res.status(400).json({
      success: false,
      message: "This order has already been paid for."
    });
  }

  // A saved delivery location is required.
  const deliveryLocation = String(
    order.delivery_location || ""
  ).trim();

  if (!deliveryLocation) {
    return res.status(400).json({
      success: false,
      message: "Please set your delivery location first."
    });
  }

  // Retrieve the real product type from Supabase.
  const { data: product, error: productError } =
    await supabase
      .from("domkings_products")
      .select("id, type")
      .eq("id", order.product_id)
      .maybeSingle();

  if (productError) {
    throw productError;
  }

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "The ordered product could not be found."
    });
  }

  const quantity = Number(order.quantity);

  const productTotal = Math.round(
    Number(order.unit_price) * quantity
  );

  if (
    !Number.isSafeInteger(productTotal) ||
    productTotal <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid order amount."
    });
  }

  // Calculate delivery fee on the server.
  let deliveryFee;

  try {
    deliveryFee = calculateDomkingsDeliveryFee(
      deliveryLocation,
      product.type,
      quantity
    );
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }

  // Calculate the complete payment amount.
  const payment = calculateDomkingsPayment(
    productTotal,
    deliveryFee
  );

  const reference =
    `DK_${Date.now()}_${crypto
      .randomBytes(6)
      .toString("hex")}`;

  // Save the payment breakdown against this order.
  const { error: updateError } = await supabase
    .from("domkings_orders")
    .update({
      payment_reference: reference,
      payment_status: "pending",
      payment_amount: payment.customerTotal,
      delivery_fee: payment.deliveryFee,
      service_fee: payment.serviceFee,
      updated_at: new Date().toISOString()
    })
    .eq("id", order.id)
    .eq("account_id", accountId);

  if (updateError) {
    throw updateError;
  }

  let paystackResponse;

  try {
    paystackResponse = await fetch(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email,
          amount: payment.customerTotal * 100,
          currency: "NGN",
          reference,
          callback_url: DOMKINGS_CALLBACK_URL,
          metadata: {
            domkings_order_id: order.id,
            domkings_account_id: accountId,
            product_name: order.product_name,
            product_id: order.product_id,
            product_total: payment.productTotal,
            delivery_fee: payment.deliveryFee,
            delivery_location: deliveryLocation,
            service_fee: payment.serviceFee,
            customer_total: payment.customerTotal
          }
        })
      }
    );
  } catch (error) {
    console.error(
      "Paystack connection error:",
      error
    );

    await supabase
      .from("domkings_orders")
      .update({
        payment_status: "failed"
      })
      .eq("id", order.id)
      .eq("payment_reference", reference);

    return res.status(502).json({
      success: false,
      message: "Could not contact Paystack. Please try again."
    });
  }

  const paystackData =
    await paystackResponse.json();

  if (
    !paystackResponse.ok ||
    !paystackData.status ||
    !paystackData.data?.authorization_url
  ) {
    console.error(
      "Paystack initialization error:",
      paystackData
    );

    await supabase
      .from("domkings_orders")
      .update({
        payment_status: "failed"
      })
      .eq("id", order.id)
      .eq("payment_reference", reference);

    return res.status(502).json({
      success: false,
      message:
        paystackData.message ||
        "Unable to initialize payment."
    });
  }

  // Send the payment breakdown to the frontend.
  return res.json({
    success: true,
    checkout_url:
      paystackData.data.authorization_url,

    payment_reference: reference,

    payment_breakdown: {
      product_total: payment.productTotal,
      delivery_fee: payment.deliveryFee,
      service_fee: payment.serviceFee,
      total: payment.customerTotal
    }
  });
}


    /* =========================
   VERIFY DOMKINGS PAYMENT
========================= */

if (action === "verify_order_payment") {
  const accountId = String(
    req.body.account_id ?? ""
  ).trim();

  const reference = String(
    req.body.reference ?? ""
  ).trim();

  if (!accountId || !reference) {
    return res.status(400).json({
      success: false,
      message: "Account ID and payment reference are required."
    });
  }

  const { data: order, error: orderError } = await supabase
    .from("domkings_orders")
    .select("*")
    .eq("account_id", accountId)
    .eq("payment_reference", reference)
    .maybeSingle();

  if (orderError) {
    throw orderError;
  }

  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Payment order not found."
    });
  }

  // Make verification safe to repeat.
  if (order.payment_status === "paid") {
    return res.json({
      success: true,
      message: "This order has already been paid for.",
      order_id: order.id,
      payment_status: "paid"
    });
  }

  const verifyResponse = await fetch(
    `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`
      }
    }
  );

  const verifyData = await verifyResponse.json();

  if (
    !verifyResponse.ok ||
    !verifyData.status ||
    verifyData.data?.status !== "success"
  ) {
    return res.status(400).json({
      success: false,
      message: "Payment has not been confirmed."
    });
  }

  const transaction = verifyData.data;

  const expectedAmount =
    Math.round(Number(order.payment_amount) * 100);

  const verifiedOrderId = Number(
    transaction.metadata?.domkings_order_id
  );

  if (
    transaction.reference !== reference ||
    transaction.currency !== "NGN" ||
    Number(transaction.amount) !== expectedAmount ||
    verifiedOrderId !== Number(order.id)
  ) {
    console.error(
      "DOMKINGS payment verification mismatch:",
      {
        orderId: order.id,
        reference,
        expectedAmount,
        receivedAmount: transaction.amount
      }
    );

    return res.status(400).json({
      success: false,
      message: "Payment details could not be verified."
    });
  }

  // Mark payment as paid. The order is confirmed,
  // not delivered or completed yet.
  const { data: updatedOrder, error: updateError } =
    await supabase
      .from("domkings_orders")
      .update({
        payment_status: "paid",
        status: "confirmed",
        updated_at: new Date().toISOString()
      })
      .eq("id", order.id)
      .eq("account_id", accountId)
      .eq("payment_reference", reference)
      .neq("payment_status", "paid")
      .select()
      .maybeSingle();

  if (updateError) {
    throw updateError;
  }

  if (!updatedOrder) {
    return res.status(409).json({
      success: false,
      message: "Unable to update this order. Please check its payment status."
    });
  }

  return res.json({
    success: true,
    message: "Payment verified successfully.",
    order_id: updatedOrder.id,
    payment_status: "paid",
    order_status: updatedOrder.status
  });
      }


/* =========================
   SET DELIVERY LOCATION
   SAVE PER INDIVIDUAL ORDER
========================= */

if (action === "set_delivery_location") {
  const accountId = String(
    req.body.account_id || ""
  ).trim();

  const orderId = Number(req.body.order_id);

  const deliveryLocation = String(
    req.body.delivery_location || ""
  ).trim();

  if (!accountId) {
    return res.status(400).json({
      success: false,
      message: "Account ID is required."
    });
  }

  if (
    !Number.isSafeInteger(orderId) ||
    orderId <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid order ID."
    });
  }

  if (
    deliveryLocation.length < 5 ||
    deliveryLocation.length > 500
  ) {
    return res.status(400).json({
      success: false,
      message: "Please provide a valid delivery address."
    });
  }

  // Confirm that this order belongs to this customer.
  const { data: order, error: orderError } =
    await supabase
      .from("domkings_orders")
      .select("id, account_id, payment_status, status")
      .eq("id", orderId)
      .eq("account_id", accountId)
      .maybeSingle();

  if (orderError) {
    throw orderError;
  }

  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Order not found."
    });
  }

  if (
    order.status === "cancelled" ||
    order.status === "completed"
  ) {
    return res.status(400).json({
      success: false,
      message: "Delivery location cannot be changed for this order."
    });
  }

  // Save the address against this specific order.
  const { data: updatedOrder, error: updateError } =
    await supabase
      .from("domkings_orders")
      .update({
        delivery_location: deliveryLocation,
        updated_at: new Date().toISOString()
      })
      .eq("id", orderId)
      .eq("account_id", accountId)
      .select("id, delivery_location")
      .single();

  if (updateError) {
    console.error(
      "DOMKINGS delivery location update error:",
      updateError
    );

    throw updateError;
  }

  return res.json({
    success: true,
    message: "Delivery location saved successfully.",
    order_id: updatedOrder.id,
    delivery_location: updatedOrder.delivery_location
  });
}



    return res.status(400).json({
      success: false,
      message: "Invalid DOMKINGS action."
    });

  } catch (error) {
    console.error("DOMKINGS error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "An unexpected error occurred."
    });
  }
            }
            
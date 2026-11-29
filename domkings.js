
/* DOMKINGS ENTERPRISE
   Backend routes, Supabase and Cloudinary
*/

import { createClient } from "@supabase/supabase-js";
import { v2 as cloudinary } from "cloudinary";

/* =========================
   SUPABASE CONNECTION
========================= */

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "DOMKINGS: Supabase environment variables are missing."
  );
}

const supabase = createClient(
  supabaseUrl,
  supabaseKey
);


/* =========================
   CLOUDINARY CONNECTION
========================= */

if (
  !process.env.CLOUDINARY_CLOUD_NAME ||
  !process.env.CLOUDINARY_API_KEY ||
  !process.env.CLOUDINARY_API_SECRET
) {
  throw new Error(
    "DOMKINGS: Cloudinary environment variables are missing."
  );
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});


/* =========================
   CLOUDINARY IMAGE UPLOAD
========================= */

function uploadToCloudinary(file) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "domkings/products",
        resource_type: "image"
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      }
    );

    stream.end(file.buffer);
  });
}


/* =========================
   DOMKINGS ROUTE HANDLER
========================= */

export default async function domkings(req, res) {
  try {
    const { action } = req.body || {};

    switch (action) {

      /* =========================
         LOAD PRODUCTS
      ========================= */

      case "load_products": {

        const { data, error } = await supabase
          .from("domkings_products")
          .select(`
            id,
            name,
            description,
            type,
            charger_type,
            price,
            image_url,
            stock_quantity,
            is_available,
            brand,
            capacity,
            color,
            created_at
          `)
          .eq("is_available", true)
          .order("created_at", { ascending: false });

        if (error) {
          console.error(
            "DOMKINGS: Product loading error:",
            error
          );

          return res.status(500).json({
            success: false,
            message: "Unable to load products."
          });
        }

        const products = (data || []).map(product => ({
          id: product.id,
          name: product.name,
          description: product.description,

          type: product.type,
          chargerType: product.charger_type,

          price: product.price,

          image: product.image_url,
          image_url: product.image_url,

          stockQuantity: product.stock_quantity,
          isAvailable: product.is_available,

          brand: product.brand,
          capacity: product.capacity,
          color: product.color,

          createdAt: product.created_at
        }));

        return res.status(200).json({
          success: true,
          message: "DOMKINGS products loaded successfully.",
          total: products.length,
          products
        });
      }


      /* =========================
         ADD PRODUCT
      ========================= */

      case "add_product": {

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
        } = req.body || {};

        const cleanName = String(name || "").trim();
        const cleanDescription = String(description || "").trim();

        const cleanType = String(type || "").trim().toLowerCase();

        const cleanChargerType = String(
          charger_type || ""
        ).trim().toLowerCase();

        const numericPrice = Number(price);
        const numericStock = Number(stock_quantity);

        /* =========================
           VALIDATION
        ========================= */

        if (!cleanName) {
          return res.status(400).json({
            success: false,
            message: "Product name is required."
          });
        }

        if (!["powerbank", "charger"].includes(cleanType)) {
          return res.status(400).json({
            success: false,
            message: "Invalid product category."
          });
        }

        if (
          cleanType === "charger" &&
          !["cord", "complete", "head"].includes(cleanChargerType)
        ) {
          return res.status(400).json({
            success: false,
            message: "Please select a valid charger category."
          });
        }

        if (
          cleanType === "powerbank" &&
          cleanChargerType
        ) {
          return res.status(400).json({
            success: false,
            message: "Power banks cannot have a charger category."
          });
        }

        if (
          price === undefined ||
          price === "" ||
          !Number.isFinite(numericPrice) ||
          numericPrice < 0
        ) {
          return res.status(400).json({
            success: false,
            message: "Enter a valid product price."
          });
        }

        if (
          stock_quantity === undefined ||
          stock_quantity === "" ||
          !Number.isInteger(numericStock) ||
          numericStock < 0
        ) {
          return res.status(400).json({
            success: false,
            message: "Enter a valid stock quantity."
          });
        }

        if (!req.file) {
          return res.status(400).json({
            success: false,
            message: "Product image is required."
          });
        }

        const allowedMimeTypes = [
          "image/jpeg",
          "image/png",
          "image/webp"
        ];

        if (!allowedMimeTypes.includes(req.file.mimetype)) {
          return res.status(400).json({
            success: false,
            message: "Only JPG, PNG and WEBP images are allowed."
          });
        }

        /* =========================
           UPLOAD IMAGE
        ========================= */

        let uploadedImage;

        try {
          uploadedImage = await uploadToCloudinary(req.file);
        } catch (uploadError) {
          console.error(
            "DOMKINGS: Cloudinary upload error:",
            uploadError
          );

          return res.status(500).json({
            success: false,
            message: "Unable to upload product image."
          });
        }

        /* =========================
           SAVE PRODUCT
        ========================= */

        const productData = {
          name: cleanName,
          description: cleanDescription || null,

          type: cleanType,

          charger_type:
            cleanType === "charger"
              ? cleanChargerType
              : null,

          price: numericPrice,

          image_url: uploadedImage.secure_url,

          stock_quantity: numericStock,
          is_available: true,

          brand: String(brand || "").trim() || null,
          capacity: String(capacity || "").trim() || null,
          color: String(color || "").trim() || null
        };

        const { data, error } = await supabase
          .from("domkings_products")
          .insert(productData)
          .select()
          .single();

        if (error) {
          console.error(
            "DOMKINGS: Product database error:",
            error
          );

          // Remove uploaded image if database save fails
          try {
            await cloudinary.uploader.destroy(
              uploadedImage.public_id
            );
          } catch (cleanupError) {
            console.error(
              "DOMKINGS: Image cleanup error:",
              cleanupError
            );
          }

          return res.status(500).json({
            success: false,
            message: "Image uploaded, but product could not be saved."
          });
        }

        return res.status(201).json({
          success: true,
          message: "Product published successfully.",
          product: {
            id: data.id,
            name: data.name,
            type: data.type,
            chargerType: data.charger_type,
            price: data.price,
            image: data.image_url,
            stockQuantity: data.stock_quantity,
            brand: data.brand,
            capacity: data.capacity,
            color: data.color
          }
        });
      }


      /* =========================
         INVALID ACTION
      ========================= */

      default:
        return res.status(400).json({
          success: false,
          message: "Invalid DOMKINGS action.",
          receivedAction: action || null
        });
    }

  } catch (error) {
    console.error(
      "DOMKINGS BACKEND ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred."
    });
  }
}


/* DOMKINGS ENTERPRISE
   Backend routes and Supabase integration
*/

import { createClient } from "@supabase/supabase-js";

/* =========================
   SUPABASE CONNECTION
========================= */

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("DOMKINGS: Supabase environment variables are missing.");
}

const supabase = createClient(
  supabaseUrl,
  supabaseKey
);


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

        // Format database records for the frontend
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

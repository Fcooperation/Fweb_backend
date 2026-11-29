
/* DOMKINGS ENTERPRISE
   Backend routes and test data
*/

const testProducts = [
  {
    id: 1,
    name: "20,000mAh Power Bank",
    type: "powerbank",
    price: 25000,
    image: "https://placehold.co/600x600?text=Power+Bank",
    description: "High-capacity portable power bank."
  },
  {
    id: 2,
    name: "10,000mAh Power Bank",
    type: "powerbank",
    price: 15000,
    image: "https://placehold.co/600x600?text=Power+Bank+10K",
    description: "Compact power bank for everyday use."
  },
  {
    id: 3,
    name: "Type-C Charging Cable",
    type: "charger",
    chargerType: "cord",
    price: 3500,
    image: "https://placehold.co/600x600?text=Type-C+Cable",
    description: "Durable Type-C charging cable."
  },
  {
    id: 4,
    name: "Fast Charging Set",
    type: "charger",
    chargerType: "complete",
    price: 8500,
    image: "https://placehold.co/600x600?text=Complete+Charger",
    description: "Complete fast charging set."
  },
  {
    id: 5,
    name: "20W Fast Charger Head",
    type: "charger",
    chargerType: "head",
    price: 6000,
    image: "https://placehold.co/600x600?text=Charger+Head",
    description: "20W fast charging adapter."
  }
];


/* =========================
   DOMKINGS ROUTE HANDLER
========================= */

export default async function domkings(req, res) {
  try {
    const { action } = req.body || {};

    switch (action) {

      case "load_products":
        return res.status(200).json({
          success: true,
          message: "DOMKINGS products loaded successfully.",
          products: testProducts
        });

      default:
        return res.status(400).json({
          success: false,
          message: "Invalid DOMKINGS action.",
          receivedAction: action || null
        });
    }

  } catch (error) {
    console.error("DOMKINGS BACKEND ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "An internal server error occurred."
    });
  }
          }

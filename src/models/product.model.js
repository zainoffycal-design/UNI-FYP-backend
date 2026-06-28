import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    dosage: { type: String, default: "" },
    usage: { type: String, default: "" },
    sideEffects: { type: String, default: "" },
    price: { type: Number, required: true, min: 0 },
    category: { type: String, required: true, trim: true },
    stock: { type: Number, required: true, min: 0 },

    // Single image only
    image: {
      public_id: { type: String, required: true },
      url: { type: String, required: true },
    },

    is_flash_sale: { type: Boolean, default: false },
    flash_sale_price: { type: Number, min: 0 },
    flash_sale_start: { type: Date },
    flash_sale_end: { type: Date },
    is_featured: { type: Boolean, default: false },

    owner: { type: mongoose.Schema.Types.ObjectId, ref: "Auth", required: true },
  },
  { timestamps: true }
);

productSchema.index({ owner: 1, category: 1 });

export const Product = mongoose.model("Product", productSchema);

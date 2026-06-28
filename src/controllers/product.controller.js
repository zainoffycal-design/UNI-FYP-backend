import { isValidObjectId } from "mongoose";
import { Product } from "../models/product.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { CustomError } from "../utils/customError.js";
import {
  removeFromCloudinary,
  uploadOnCloudinary,
} from "../utils/cloudinary.js";

// ─── CREATE ──────────────────────────────────────────────────────────────────
const createProduct = asyncHandler(async (req, res, next) => {
  const ownerId = req?.user?._id;
  if (!ownerId) return next(new CustomError(401, "Unauthorized"));

  const { name, description, dosage, usage, sideEffects, price, category, stock, is_flash_sale, flash_sale_price, is_featured } = req.body;
  const file = req.file;

  if (!name || !description || !price || !category || !stock) {
    return next(new CustomError(400, "Please provide all required fields"));
  }

  if (!file) return next(new CustomError(400, "Please provide a product image"));

  if (is_flash_sale === "true" && (!flash_sale_price || parseFloat(flash_sale_price) >= parseFloat(price))) {
    return next(new CustomError(400, "Flash sale price must be less than regular price"));
  }

  const uploaded = await uploadOnCloudinary(file, "products");
  if (!uploaded) return next(new CustomError(500, "Failed to upload image"));

  const productData = {
    name,
    description,
    dosage: dosage || "",
    usage: usage || "",
    sideEffects: sideEffects || "",
    price: parseFloat(price),
    category,
    stock: parseInt(stock),
    image: { public_id: uploaded.public_id, url: uploaded.secure_url },
    owner: ownerId,
    is_featured: is_featured === "true" || is_featured === true,
  };

  if (is_flash_sale === "true") {
    productData.is_flash_sale = true;
    productData.flash_sale_price = parseFloat(flash_sale_price);
    productData.flash_sale_start = new Date();
    productData.flash_sale_end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  }

  const product = await Product.create(productData);
  res.status(201).json({ success: true, message: "Product created successfully", data: product });
});

// ─── GET ALL ─────────────────────────────────────────────────────────────────
const getAllProducts = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, category, minPrice, maxPrice, search, sortBy = "createdAt", sortOrder = "desc" } = req.query;

  const query = {};
  if (category) query.category = { $regex: category, $options: "i" };
  if (minPrice || maxPrice) {
    query.price = {};
    if (minPrice) query.price.$gte = parseFloat(minPrice);
    if (maxPrice) query.price.$lte = parseFloat(maxPrice);
  }
  if (search) {
    query.$or = [
      { name: { $regex: search, $options: "i" } },
      { description: { $regex: search, $options: "i" } },
      { category: { $regex: search, $options: "i" } },
      { usage: { $regex: search, $options: "i" } },
    ];
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const sortOptions = { [sortBy]: sortOrder === "desc" ? -1 : 1 };

  const products = await Product.find(query).populate("owner", "name email").sort(sortOptions).skip(skip).limit(parseInt(limit));
  const totalProducts = await Product.countDocuments(query);

  res.status(200).json({
    success: true,
    data: products,
    pagination: {
      currentPage: parseInt(page),
      totalPages: Math.ceil(totalProducts / parseInt(limit)),
      totalProducts,
      hasNext: parseInt(page) < Math.ceil(totalProducts / parseInt(limit)),
      hasPrev: parseInt(page) > 1,
    },
  });
});

// ─── GET ONE ──────────────────────────────────────────────────────────────────
const getOneProduct = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) return next(new CustomError(400, "Invalid product ID"));
  const product = await Product.findById(id).populate("owner", "name email");
  if (!product) return next(new CustomError(404, "Product not found"));
  res.status(200).json({ success: true, data: product });
});

// ─── GET BY CATEGORY ─────────────────────────────────────────────────────────
const getProductsByCategory = asyncHandler(async (req, res, next) => {
  const { categoryName } = req.params;
  if (!categoryName) return next(new CustomError(400, "Category name is required"));

  const { page = 1, limit = 20, minPrice, maxPrice, sortBy = "createdAt", sortOrder = "desc" } = req.query;
  const query = { category: { $regex: categoryName, $options: "i" } };
  if (minPrice || maxPrice) {
    query.price = {};
    if (minPrice) query.price.$gte = parseFloat(minPrice);
    if (maxPrice) query.price.$lte = parseFloat(maxPrice);
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const products = await Product.find(query)
    .populate("owner", "name email")
    .sort({ [sortBy]: sortOrder === "desc" ? -1 : 1 })
    .skip(skip)
    .limit(parseInt(limit));
  const totalProducts = await Product.countDocuments(query);

  res.status(200).json({
    success: true,
    data: products,
    category: categoryName,
    pagination: {
      currentPage: parseInt(page),
      totalPages: Math.ceil(totalProducts / parseInt(limit)),
      totalProducts,
      hasNext: parseInt(page) < Math.ceil(totalProducts / parseInt(limit)),
      hasPrev: parseInt(page) > 1,
    },
  });
});

// ─── UPDATE ───────────────────────────────────────────────────────────────────
const updateProduct = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const ownerId = req?.user?._id;
  if (!isValidObjectId(id)) return next(new CustomError(400, "Invalid product ID"));
  if (!ownerId) return next(new CustomError(401, "Unauthorized"));

  const product = await Product.findById(id);
  if (!product) return next(new CustomError(404, "Product not found"));
  if (product.owner.toString() !== ownerId.toString()) return next(new CustomError(403, "Forbidden"));

  const { name, description, dosage, usage, sideEffects, price, category, stock, is_flash_sale, flash_sale_price, is_featured } = req.body;
  const file = req.file;

  if (name !== undefined) product.name = name;
  if (description !== undefined) product.description = description;
  if (dosage !== undefined) product.dosage = dosage;
  if (usage !== undefined) product.usage = usage;
  if (sideEffects !== undefined) product.sideEffects = sideEffects;
  if (price !== undefined) product.price = parseFloat(price);
  if (category !== undefined) product.category = category;
  if (stock !== undefined) product.stock = parseInt(stock);
  if (is_featured !== undefined) product.is_featured = is_featured === "true" || is_featured === true;

  if (is_flash_sale !== undefined) {
    if (is_flash_sale === "true") {
      product.is_flash_sale = true;
      if (flash_sale_price && parseFloat(flash_sale_price) < product.price) {
        product.flash_sale_price = parseFloat(flash_sale_price);
        product.flash_sale_start = new Date();
        product.flash_sale_end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      }
    } else {
      product.is_flash_sale = false;
      product.flash_sale_price = undefined;
      product.flash_sale_start = undefined;
      product.flash_sale_end = undefined;
    }
  }

  if (file) {
    // Remove old image from Cloudinary then upload new one
    if (product.image?.public_id) {
      await removeFromCloudinary(product.image.public_id, "image");
    }
    const uploaded = await uploadOnCloudinary(file, "products");
    if (!uploaded) return next(new CustomError(500, "Failed to upload image"));
    product.image = { public_id: uploaded.public_id, url: uploaded.secure_url };
  }

  await product.save();
  res.status(200).json({ success: true, message: "Product updated successfully", data: product });
});

// ─── DELETE ───────────────────────────────────────────────────────────────────
const deleteProduct = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const ownerId = req?.user?._id;
  if (!isValidObjectId(id)) return next(new CustomError(400, "Invalid product ID"));
  if (!ownerId) return next(new CustomError(401, "Unauthorized"));

  const product = await Product.findById(id);
  if (!product) return next(new CustomError(404, "Product not found"));
  if (product.owner.toString() !== ownerId.toString()) return next(new CustomError(403, "Forbidden"));

  if (product.image?.public_id) {
    await removeFromCloudinary(product.image.public_id, "image");
  }

  await Product.findByIdAndDelete(id);
  res.status(200).json({ success: true, message: "Product deleted successfully" });
});

// ─── GET MY PRODUCTS ─────────────────────────────────────────────────────────
const getMyProducts = asyncHandler(async (req, res, next) => {
  const ownerId = req?.user?._id;
  if (!ownerId) return next(new CustomError(401, "Unauthorized"));
  const products = await Product.find({ owner: ownerId }).populate("owner", "name email");
  res.status(200).json({ success: true, data: products });
});

export { createProduct, getAllProducts, getOneProduct, getMyProducts, getProductsByCategory, updateProduct, deleteProduct };

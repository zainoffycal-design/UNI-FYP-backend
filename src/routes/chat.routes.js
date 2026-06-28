import express from "express";
import { chat } from "../controllers/chat.controller.js";

const router = express.Router();

// POST /api/chat  — no auth required (public chatbot)
router.post("/", chat);

export default router;

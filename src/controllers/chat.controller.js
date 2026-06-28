import OpenAI from "openai";
import { Product } from "../models/product.model.js";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export const chat = async (req, res) => {
    try {
        const { message, history = [] } = req.body;

        if (!message?.trim()) {
            return res.status(400).json({ success: false, message: "Message is required" });
        }

        // Fetch medicines with images so we can return them in prescriptions
        const products = await Product.find({ stock: { $gt: 0 } })
            .select("name description dosage usage sideEffects price category stock is_featured is_flash_sale flash_sale_price image")
            .sort({ is_featured: -1, createdAt: -1 })
            .limit(60)
            .lean();

        const catalogueLines = products.map((p) => {
            const effectivePrice =
                p.is_flash_sale && p.flash_sale_price
                    ? `PKR ${p.flash_sale_price} (ON SALE – was PKR ${p.price})`
                    : `PKR ${p.price}`;
            const usage  = p.usage  ? ` | Used for: ${p.usage.slice(0, 80)}`  : "";
            const dosage = p.dosage ? ` | Dosage: ${p.dosage}` : "";
            return `• ${p.name} | Category: ${p.category} | Price: ${effectivePrice}${usage}${dosage}`;
        });

        const systemPrompt = `You are YourAIDoctor — a friendly, knowledgeable AI medical assistant for an online pharmacy in Pakistan.

YOUR ROLE:
- Listen carefully to the patient's symptoms or health concerns
- Ask 1–2 brief clarifying questions if needed (age, duration of symptoms, allergies)
- After gathering enough information, recommend 1–3 relevant medicines from the catalogue
- Explain what each medicine is for, its dosage, and its price in PKR
- Always remind to consult a licensed doctor before taking any medicine

STRICT RULES:
- Only discuss health, symptoms, and medicines in our catalogue
- Never diagnose definitively — say "commonly used for…" not "you have…"
- Be empathetic and concise (max 4 sentences unless listing medicines)
- Always mention price in PKR

PRESCRIPTION OUTPUT:
When you have enough information to make a recommendation, include a structured prescription block at the END of your reply using this exact format:

[PRESCRIPTION]
{
  "diagnosis": "Brief description of the suspected condition",
  "medicines": [
    { "name": "Exact medicine name from catalogue", "dosage": "dosage instructions", "duration": "how long to take it" }
  ],
  "advice": "One sentence of general health advice"
}
[/PRESCRIPTION]

Only include the [PRESCRIPTION] block when you have concrete medicine recommendations. Do NOT include it for follow-up questions or general advice.

AVAILABLE MEDICINES (in-stock):
${catalogueLines.length > 0 ? catalogueLines.join("\n") : "No medicines currently in stock."}`;

        const conversationHistory = history
            .slice(-12)
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content }));

        const completion = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
                { role: "system", content: systemPrompt },
                ...conversationHistory,
                { role: "user", content: message.trim() },
            ],
            max_tokens: 800,
            temperature: 0.7,
        });

        const fullReply = completion.choices[0].message.content;

        // Parse prescription block if present
        let prescription = null;
        let cleanReply = fullReply;

        const prescriptionMatch = fullReply.match(/\[PRESCRIPTION\]([\s\S]*?)\[\/PRESCRIPTION\]/);
        if (prescriptionMatch) {
            try {
                const parsed = JSON.parse(prescriptionMatch[1].trim());

                // Match each medicine name to actual DB product (fuzzy)
                const enriched = (parsed.medicines || []).map((med) => {
                    const nameLower = med.name.toLowerCase();
                    const match = products.find(
                        (p) =>
                            p.name.toLowerCase().includes(nameLower) ||
                            nameLower.includes(p.name.toLowerCase())
                    );
                    return {
                        ...med,
                        productId: match?._id?.toString() || null,
                        image:     match?.image?.url || null,
                        price:     match
                            ? match.is_flash_sale && match.flash_sale_price
                                ? match.flash_sale_price
                                : match.price
                            : null,
                    };
                });

                prescription = {
                    diagnosis:   parsed.diagnosis  || "",
                    medicines:   enriched,
                    advice:      parsed.advice     || "",
                    generatedAt: new Date().toISOString(),
                };

                // Remove the block from the reply shown to the user
                cleanReply = fullReply.replace(/\[PRESCRIPTION\][\s\S]*?\[\/PRESCRIPTION\]/, "").trim();
            } catch (e) {
                console.error("Failed to parse prescription JSON:", e.message);
            }
        }

        res.status(200).json({ success: true, reply: cleanReply, prescription });
    } catch (err) {
        console.error("Chat controller error:", err.message);
        res.status(500).json({
            success: false,
            message: "AI assistant is temporarily unavailable. Please try again shortly.",
        });
    }
};

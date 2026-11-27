import { rateLimit } from "express-rate-limit"

export const pokemonRateLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 120,
	standardHeaders: true,
	legacyHeaders: false,

	message: {
		message: "Too many requests. Please try again later.",
	},

	handler: (_req, res) => {
		return res.status(429).json({
			message: "Too many requests. Please try again later.",
		})
	},
})

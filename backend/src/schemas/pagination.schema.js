import { z } from "zod"

export const MAX_POKEMON_LIMIT = 150
export const MAX_POKEMON_OFFSET = 1_000_000

export const queryInteger = (fallback, minimum, maximum) =>
	z
		.string()
		.regex(/^\d+$/)
		.transform(Number)
		.pipe(z.number().int().min(minimum).max(maximum))
		.optional()
		.transform((value) => value ?? fallback)

export const paginationSchema = z.object({
	limit: queryInteger(50, 1, MAX_POKEMON_LIMIT),
	offset: queryInteger(0, 0, MAX_POKEMON_OFFSET),
})

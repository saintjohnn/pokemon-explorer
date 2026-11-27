import GatewayTimeoutError from "../errors/gateway-timeout.error.js"
import PokeApiError from "../errors/poke-api.error.js"
import { createPokeApiUrl } from "../utils/pokeapi-url.js"
import { singleFlight } from "../utils/single-flight.js"

const requestTimeoutMs = 10_000

export default async function pokeApi(pathOrUrl) {
	const url = createPokeApiUrl(pathOrUrl)

	return singleFlight(url.toString(), async () => {
		let response

		try {
			response = await fetch(url, {
				redirect: "error",
				signal: AbortSignal.timeout(requestTimeoutMs),
			})
		} catch (error) {
			if (error.name === "TimeoutError" || error.name === "AbortError") {
				throw new GatewayTimeoutError("External service timed out", {
					cause: error,
				})
			}

			throw new PokeApiError("Unable to reach the external service", {
				cause: error,
			})
		}

		if (!response.ok) {
			throw new PokeApiError(`External service responded with status ${response.status}`)
		}

		const contentType = response.headers.get("content-type") ?? ""

		if (!contentType.includes("application/json")) {
			throw new PokeApiError("External service returned an invalid response")
		}

		try {
			return await response.json()
		} catch (error) {
			throw new PokeApiError("External service returned invalid JSON", {
				cause: error,
			})
		}
	})
}

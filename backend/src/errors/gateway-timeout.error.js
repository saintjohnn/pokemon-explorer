import AppError from "./app.error.js"

export default class GatewayTimeoutError extends AppError {
	constructor(message = "External service timed out", options) {
		super(message, 504, options)
	}
}

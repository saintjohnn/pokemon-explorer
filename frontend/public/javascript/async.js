export function debounce(callback, delay) {
	let timeoutId

	function debounced(...args) {
		clearTimeout(timeoutId)

		timeoutId = setTimeout(() => {
			timeoutId = undefined
			callback(...args)
		}, delay)
	}

	debounced.cancel = () => {
		clearTimeout(timeoutId)
		timeoutId = undefined
	}

	return debounced
}

export function throttle(callback, delay, { trailing = true } = {}) {
	let lastExecution = 0
	let timeoutId
	let lastArgs
	let lastThis

	function invoke() {
		lastExecution = Date.now()

		const args = lastArgs
		const context = lastThis

		lastArgs = undefined
		lastThis = undefined

		callback.apply(context, args)
	}

	function throttled(...args) {
		const now = Date.now()
		const remaining = delay - (now - lastExecution)

		lastArgs = args
		lastThis = this

		if (remaining <= 0) {
			clearTimeout(timeoutId)
			timeoutId = undefined

			invoke()
			return
		}

		if (trailing && timeoutId === undefined) {
			timeoutId = setTimeout(() => {
				timeoutId = undefined
				invoke()
			}, remaining)
		}
	}

	throttled.cancel = () => {
		clearTimeout(timeoutId)

		timeoutId = undefined
		lastArgs = undefined
		lastThis = undefined
	}

	return throttled
}

// ==UserScript==
// @name         Pixiv Danbooru Search and Upload
// @namespace    https://github.com/AkaringoP
// @version      0.1.0
// @author       AkaringoP
// @description  Show Danbooru-presence bars on pixiv thumbnails and artworks and add a one-click Danbooru upload button. For the mobile pages (Tampermonkey).
// @license      MIT
// @icon         https://danbooru.donmai.us/favicon.ico
// @match        *://www.pixiv.net/*
// @connect      danbooru.donmai.us
// @connect      donmai.us
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	function isMobileBrowser(info) {
		return info.uaDataMobile ?? info.userAgent.includes("Mobi");
	}
	function readBrowserInfo(nav) {
		const data = Reflect.get(nav, "userAgentData");
		const mobile = typeof data === "object" && data !== null && "mobile" in data ? data.mobile : void 0;
		return {
			userAgent: nav.userAgent,
			uaDataMobile: typeof mobile === "boolean" ? mobile : void 0
		};
	}
	function main() {
		if (!isMobileBrowser(readBrowserInfo(navigator))) {
			console.info(`[PDSU] v0.1.0 idle: not a mobile browser`);
			return;
		}
		document.documentElement.dataset["pdsu"] = "0.1.0";
		console.info(`[PDSU] v0.1.0 loaded`);
	}
	main();
})();

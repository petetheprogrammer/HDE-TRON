(() => {
    const scanner = document.querySelector("[data-scanner]");
    if (!scanner) return;

    const input = document.querySelector("#id_serial_number");
    const status = document.querySelector("#scanner-status");
    const once = scanner.querySelector("[data-scan-once]");
    const continuous = scanner.querySelector("[data-scan-continuous]");
    const stop = scanner.querySelector("[data-scan-stop]");
    const fileInput = scanner.querySelector('input[type="file"]');
    const camera = scanner.querySelector("[data-camera]");
    const video = scanner.querySelector("[data-video]");
    const detected = scanner.querySelector("[data-detected]");
    const list = scanner.querySelector("[data-code-list]");
    const cameraAvailable = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
    const fileAvailable = Boolean(window.URL?.createObjectURL);
    const idleStatus = cameraAvailable
        ? "Aim your camera at a label, or choose an image."
        : "Camera access requires HTTPS or localhost. You can still scan an image.";
    const seen = new Set();
    let library;
    let decoder;
    let active;
    let imageRequest = 0;

    function say(message) {
        if (status.textContent !== message) status.textContent = message;
    }

    function updateControls() {
        once.disabled = continuous.disabled = !cameraAvailable || Boolean(active);
        fileInput.disabled = !fileAvailable;
        fileInput.closest("label").classList.toggle("is-disabled", !fileAvailable);
    }

    function clearResults() {
        seen.clear();
        list.replaceChildren();
        detected.hidden = true;
    }

    function addResults(codes) {
        const values = [];
        for (const code of codes) {
            const value = String(code.rawValue ?? "").trim();
            if (!value || value.length > 100 || value.includes("\0") || seen.has(value) || seen.size >= 16) {
                continue;
            }
            seen.add(value);
            values.push(value);
            const row = document.createElement("li");
            const button = document.createElement("button");
            button.type = "button";
            button.className = "button button-secondary";
            const text = document.createElement("span");
            text.className = "detected-code-value";
            text.textContent = value;
            const format = document.createElement("span");
            format.className = "detected-code-format";
            format.textContent = String(code.format ?? "").replaceAll("_", " ").toUpperCase();
            button.append(text, format);
            button.addEventListener("click", () => {
                input.value = value;
                input.focus();
                say("Code selected. Review and save the record.");
            });
            row.append(button);
            list.append(row);
        }
        detected.hidden = seen.size === 0;
        return values;
    }

    function loadLibrary() {
        if (window.ZXing) return Promise.resolve(window.ZXing);
        if (!library) {
            library = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = scanner.dataset.decoderSrc;
                script.onload = () => {
                    if (window.ZXing) resolve(window.ZXing);
                    else reject(new Error("Barcode reader did not load"));
                };
                script.onerror = () => {
                    script.remove();
                    reject(new Error("Barcode reader could not be loaded"));
                };
                document.head.append(script);
            }).catch((error) => {
                library = undefined;
                throw error;
            });
        }
        return library;
    }

    async function softwareDecoder() {
        const zx = await loadLibrary();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", {willReadFrequently: true});
        if (!context) throw new Error("Image decoding requires a canvas");
        const hints = new Map([
            [zx.DecodeHintType.POSSIBLE_FORMATS, [
                zx.BarcodeFormat.CODE_128, zx.BarcodeFormat.CODE_39,
                zx.BarcodeFormat.EAN_13, zx.BarcodeFormat.EAN_8,
                zx.BarcodeFormat.UPC_A, zx.BarcodeFormat.UPC_E, zx.BarcodeFormat.ITF,
            ]],
        ]);
        const readers = [
            new zx.DataMatrixReader(), new zx.QRCodeReader(), new zx.MultiFormatOneDReader(hints),
            new zx.PDF417Reader(), new zx.AztecCodeReader(),
        ];
        return (source) => {
            const width = source.videoWidth || source.naturalWidth || source.width;
            const height = source.videoHeight || source.naturalHeight || source.height;
            if (!width || !height) return [];
            const scale = Math.min(1, 1120 / Math.max(width, height));
            const targetWidth = Math.max(1, Math.round(width * scale));
            const targetHeight = Math.max(1, Math.round(height * scale));
            if (canvas.width !== targetWidth) canvas.width = targetWidth;
            if (canvas.height !== targetHeight) canvas.height = targetHeight;
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
            const luminance = new Uint8ClampedArray(canvas.width * canvas.height);
            for (let i = 0, pixel = 0; pixel < luminance.length; i += 4, pixel++) {
                luminance[pixel] = (rgba[i] * 306 + rgba[i + 1] * 601 + rgba[i + 2] * 117 + 512) >> 10;
            }
            const sourceImage = new zx.RGBLuminanceSource(luminance, canvas.width, canvas.height);
            const bitmap = new zx.BinaryBitmap(new zx.HybridBinarizer(sourceImage));
            for (const reader of readers) {
                try {
                    const result = reader.decode(bitmap, hints);
                    return [{rawValue: result.getText(), format: zx.BarcodeFormat[result.getBarcodeFormat()]}];
                } catch (error) {
                    if (!(error instanceof zx.NotFoundException || error instanceof zx.FormatException ||
                          error instanceof zx.ChecksumException || error instanceof zx.ReaderException)) {
                        throw error;
                    }
                }
            }
            return [];
        };
    }

    function getDecoder() {
        if (!decoder) {
            decoder = (async () => {
                if ("BarcodeDetector" in window) {
                    try {
                        const formats = await window.BarcodeDetector.getSupportedFormats();
                        if (["data_matrix", "qr_code", "code_128"].every((format) => formats.includes(format))) {
                            const native = new window.BarcodeDetector({formats});
                            return async (source) => {
                                try {
                                    return await native.detect(source);
                                } catch (error) {
                                    if (error?.name !== "NotSupportedError") throw error;
                                    const fallback = await softwareDecoder();
                                    decoder = Promise.resolve(fallback);
                                    return fallback(source);
                                }
                            };
                        }
                    } catch {
                        // The same interface is provided by the bundled reader below.
                    }
                }
                return softwareDecoder();
            })().catch((error) => {
                decoder = undefined;
                throw error;
            });
        }
        return decoder;
    }

    function closeCamera(message = "") {
        const session = active;
        if (session) {
            active = undefined;
            clearTimeout(session.tick);
            clearTimeout(session.deadline);
            session.stream?.getTracks().forEach((track) => track.stop());
        }
        video.srcObject = null;
        camera.hidden = true;
        updateControls();
        if (message) say(message);
    }

    async function scanFrame(session) {
        if (active !== session) return;
        try {
            if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                const codes = await session.decode(video);
                if (active !== session) return;
                const found = addResults(codes);
                if (found.length && !session.continuous) {
                    if (found.length === 1) {
                        input.value = found[0];
                        input.focus();
                        closeCamera("Code found. Review and save the record.");
                    } else {
                        closeCamera("Choose the code you want to save.");
                    }
                    return;
                }
                if (found.length) say("Choose a detected code to fill the serial field.");
                if (seen.size >= 16) {
                    closeCamera("The results are full. Choose a code or restart scanning.");
                    return;
                }
            }
        } catch {
            if (active === session) closeCamera("The camera scan couldn't finish. Try an image or type the serial.");
            return;
        }
        if (active === session) session.tick = setTimeout(() => scanFrame(session), 320);
    }

    async function openCamera(isContinuous) {
        if (!cameraAvailable || active) return;
        imageRequest++;
        clearResults();
        const session = {continuous: isContinuous};
        active = session;
        camera.hidden = false;
        updateControls();
        say("Waiting for camera access...");

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {facingMode: {ideal: "environment"}},
                audio: false,
            });
            if (active !== session) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            session.stream = stream;
            for (const track of stream.getVideoTracks()) {
                track.addEventListener("ended", () => {
                    if (active === session) closeCamera("The camera disconnected. You can still enter a serial.");
                }, {once: true});
            }
            video.srcObject = stream;
            await video.play();
            if (active !== session) return;
            say("Loading the barcode reader...");
            session.decode = await getDecoder();
            if (active !== session) return;
            say("Hold the label steady in the camera preview.");
            if (!isContinuous) {
                session.deadline = setTimeout(() => {
                    if (active === session) closeCamera("No code found. Try better lighting, an image, or manual entry.");
                }, 20000);
            }
            scanFrame(session);
        } catch {
            if (active === session) closeCamera("The camera couldn't start. Check permission or scan an image.");
        }
    }

    async function scanImage(file) {
        closeCamera();
        const request = ++imageRequest;
        clearResults();
        if (file.size > 12 * 1024 * 1024) {
            say("Choose an image smaller than 12 MB.");
            return;
        }
        say("Reading the image...");
        const url = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const decode = await getDecoder();
            if (imageRequest !== request) return;
            const codes = await decode(image);
            if (imageRequest !== request) return;
            const found = addResults(codes);
            if (found.length === 1) {
                input.value = found[0];
                input.focus();
                say("Code found. Review and save the record.");
            } else {
                say(found.length ? "Choose the code you want to save." : "No readable code found. Try a sharper image or type the serial.");
            }
        } catch {
            if (imageRequest === request) say("The image couldn't be read. Choose another file or type the serial.");
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    once.addEventListener("click", () => openCamera(false));
    continuous.addEventListener("click", () => openCamera(true));
    stop.addEventListener("click", () => {
        closeCamera("Camera stopped.");
        once.focus();
    });
    fileInput.addEventListener("change", () => {
        const file = fileInput.files[0];
        if (file) scanImage(file);
        fileInput.value = "";
    });
    window.addEventListener("pagehide", () => {
        imageRequest++;
        closeCamera(idleStatus);
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden && active) closeCamera("Camera paused while the page was hidden.");
    });

    updateControls();
    say(fileAvailable ? idleStatus : "Manual entry is available above.");
})();

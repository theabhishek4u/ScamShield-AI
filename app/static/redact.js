/* ScamShield AI — Client-side screenshot redactor, EXIF orientation normalizer, and pixel flattener */
(function (global) {
  "use strict";

  const MAX_FINAL_BYTES = 2 * 1024 * 1024; // 2 MiB
  const MAX_PIXELS = 4_000_000;            // 4 MP
  const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

  function createRedactor(options) {
    const canvas = options.canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    const onStateChange = options.onStateChange || function () {};
    const onError = options.onError || function () {};

    let sourceBitmap = null;
    let imageWidth = 0;
    let imageHeight = 0;
    let masks = [];
    let selectedIndex = -1;
    let dragStart = null;
    let dragCurrent = null;
    let finalBlob = null;
    let finalPreviewUrl = null;
    let sourceSizeBytes = 0;
    let preferredOutputMime = "image/png";

    function revokePreviewUrl() {
      if (finalPreviewUrl) {
        URL.revokeObjectURL(finalPreviewUrl);
        finalPreviewUrl = null;
      }
    }

    function clear() {
      if (sourceBitmap && typeof sourceBitmap.close === "function") {
        sourceBitmap.close();
      }
      sourceBitmap = null;
      imageWidth = 0;
      imageHeight = 0;
      masks = [];
      selectedIndex = -1;
      dragStart = null;
      dragCurrent = null;
      finalBlob = null;
      sourceSizeBytes = 0;
      revokePreviewUrl();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 1;
      canvas.height = 1;
      notify();
    }

    function notify() {
      onStateChange({
        hasImage: Boolean(sourceBitmap),
        width: imageWidth,
        height: imageHeight,
        sourceSizeBytes: sourceSizeBytes,
        finalSizeBytes: finalBlob ? finalBlob.size : 0,
        finalMime: finalBlob ? finalBlob.type : "",
        finalPreviewUrl: finalPreviewUrl,
        maskCount: masks.length,
        selectedIndex: selectedIndex,
      });
    }

    function clampMask(m) {
      const minSize = Math.max(12, Math.round(Math.min(imageWidth, imageHeight) * 0.03));
      const w = Math.max(minSize, Math.min(imageWidth, Math.round(m.w)));
      const h = Math.max(minSize, Math.min(imageHeight, Math.round(m.h)));
      const x = Math.max(0, Math.min(imageWidth - w, Math.round(m.x)));
      const y = Math.max(0, Math.min(imageHeight - h, Math.round(m.y)));
      return { x: x, y: y, w: w, h: h };
    }

    function drawEditorCanvas() {
      if (!sourceBitmap) return;
      canvas.width = imageWidth;
      canvas.height = imageHeight;
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, imageWidth, imageHeight);
      ctx.drawImage(sourceBitmap, 0, 0, imageWidth, imageHeight);

      masks.forEach(function (m, idx) {
        ctx.fillStyle = "#000000";
        ctx.fillRect(m.x, m.y, m.w, m.h);
        if (idx === selectedIndex) {
          ctx.save();
          ctx.strokeStyle = "#52DDE4";
          ctx.lineWidth = Math.max(2, Math.round(Math.max(imageWidth, imageHeight) * 0.004));
          ctx.setLineDash([8, 5]);
          ctx.strokeRect(m.x + 1, m.y + 1, Math.max(1, m.w - 2), Math.max(1, m.h - 2));
          ctx.restore();
        }
      });

      if (dragStart && dragCurrent) {
        const rx = Math.min(dragStart.x, dragCurrent.x);
        const ry = Math.min(dragStart.y, dragCurrent.y);
        const rw = Math.abs(dragCurrent.x - dragStart.x);
        const rh = Math.abs(dragCurrent.y - dragStart.y);
        ctx.fillStyle = "rgba(0, 0, 0, 0.78)";
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = "#52DDE4";
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }

    function canvasToBlob(targetCanvas, mime, quality) {
      return new Promise(function (resolve) {
        targetCanvas.toBlob(resolve, mime, quality);
      });
    }

    async function flattenToCleanBlob() {
      if (!sourceBitmap) {
        finalBlob = null;
        revokePreviewUrl();
        notify();
        return;
      }

      // Render onto a brand-new opaque offscreen canvas (no selection outlines, no metadata, no hidden layers)
      const outCanvas = document.createElement("canvas");
      outCanvas.width = imageWidth;
      outCanvas.height = imageHeight;
      const outCtx = outCanvas.getContext("2d", { alpha: false });
      outCtx.fillStyle = "#000000";
      outCtx.fillRect(0, 0, imageWidth, imageHeight);
      outCtx.drawImage(sourceBitmap, 0, 0, imageWidth, imageHeight);
      outCtx.fillStyle = "#000000";
      masks.forEach(function (m) {
        outCtx.fillRect(m.x, m.y, m.w, m.h);
      });

      let blob = await canvasToBlob(
        outCanvas,
        preferredOutputMime,
        preferredOutputMime === "image/jpeg" ? 0.88 : undefined
      );

      // If PNG exceeds 2 MiB, fall back to JPEG quality steps
      const jpegQualities = [0.88, 0.78, 0.68];
      if (!blob || blob.size > MAX_FINAL_BYTES) {
        for (let i = 0; i < jpegQualities.length; i++) {
          blob = await canvasToBlob(outCanvas, "image/jpeg", jpegQualities[i]);
          if (blob && blob.size <= MAX_FINAL_BYTES) {
            break;
          }
        }
      }

      if (!blob || blob.size > MAX_FINAL_BYTES) {
        finalBlob = null;
        revokePreviewUrl();
        onError("FILE_TOO_LARGE");
        notify();
        return;
      }

      finalBlob = blob;
      revokePreviewUrl();
      finalPreviewUrl = URL.createObjectURL(blob);
      notify();
    }

    async function decodeNormalized(file) {
      if (typeof createImageBitmap === "function") {
        try {
          return await createImageBitmap(file, { imageOrientation: "from-image" });
        } catch (_err) {
          // Fallback to Image element below
        }
      }
      return await new Promise(function (resolve, reject) {
        const tempUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = function () {
          URL.revokeObjectURL(tempUrl);
          resolve(img);
        };
        img.onerror = function () {
          URL.revokeObjectURL(tempUrl);
          reject(new Error("CORRUPT_IMAGE"));
        };
        img.src = tempUrl;
      });
    }

    async function loadFile(file) {
      if (!file) return;
      const typeLower = (file.type || "").toLowerCase();
      if (typeLower !== "image/png" && typeLower !== "image/jpeg" && typeLower !== "image/jpg") {
        onError("UNSUPPORTED_MEDIA_TYPE");
        return;
      }
      if (file.size === 0) {
        onError("EMPTY_INPUT");
        return;
      }
      if (file.size > MAX_SOURCE_BYTES) {
        onError("FILE_TOO_LARGE");
        return;
      }

      let decoded;
      try {
        decoded = await decodeNormalized(file);
      } catch (_err) {
        onError("CORRUPT_IMAGE");
        return;
      }

      const origW = decoded.width;
      const origH = decoded.height;
      if (!origW || !origH) {
        if (typeof decoded.close === "function") decoded.close();
        onError("CORRUPT_IMAGE");
        return;
      }

      // Scale down proportionally if pixel count exceeds 4,000,000
      let targetW = origW;
      let targetH = origH;
      if (origW * origH > MAX_PIXELS) {
        const scale = Math.sqrt(MAX_PIXELS / (origW * origH));
        targetW = Math.max(1, Math.floor(origW * scale));
        targetH = Math.max(1, Math.floor(origH * scale));
      }

      // Normalize onto an in-memory bitmap canvas to freeze orientation cleanly
      const normCanvas = document.createElement("canvas");
      normCanvas.width = targetW;
      normCanvas.height = targetH;
      const normCtx = normCanvas.getContext("2d", { alpha: false });
      normCtx.fillStyle = "#000000";
      normCtx.fillRect(0, 0, targetW, targetH);
      normCtx.drawImage(decoded, 0, 0, targetW, targetH);
      if (typeof decoded.close === "function") decoded.close();

      if (sourceBitmap && typeof sourceBitmap.close === "function") {
        sourceBitmap.close();
      }
      sourceBitmap = normCanvas;
      imageWidth = targetW;
      imageHeight = targetH;
      sourceSizeBytes = file.size;
      preferredOutputMime = typeLower === "image/png" ? "image/png" : "image/jpeg";
      masks = [];
      selectedIndex = -1;

      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    function getCanvasCoords(evt) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = imageWidth / Math.max(1, rect.width);
      const scaleY = imageHeight / Math.max(1, rect.height);
      return {
        x: Math.max(0, Math.min(imageWidth, (evt.clientX - rect.left) * scaleX)),
        y: Math.max(0, Math.min(imageHeight, (evt.clientY - rect.top) * scaleY)),
      };
    }

    function findMaskAt(pt) {
      for (let i = masks.length - 1; i >= 0; i--) {
        const m = masks[i];
        if (pt.x >= m.x && pt.x <= m.x + m.w && pt.y >= m.y && pt.y <= m.y + m.h) {
          return i;
        }
      }
      return -1;
    }

    canvas.addEventListener("pointerdown", function (evt) {
      if (!sourceBitmap) return;
      evt.preventDefault();
      canvas.focus();
      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(evt.pointerId);
        } catch (_e) {}
      }
      const pt = getCanvasCoords(evt);
      dragStart = pt;
      dragCurrent = pt;
      drawEditorCanvas();
    });

    canvas.addEventListener("pointermove", function (evt) {
      if (!dragStart) return;
      dragCurrent = getCanvasCoords(evt);
      drawEditorCanvas();
    });

    async function finishPointerDrag(evt) {
      if (!dragStart) return;
      const endPt = getCanvasCoords(evt);
      const dx = Math.abs(endPt.x - dragStart.x);
      const dy = Math.abs(endPt.y - dragStart.y);

      if (dx < 8 && dy < 8) {
        // Click/tap selects an existing mask if inside one
        const hit = findMaskAt(endPt);
        selectedIndex = hit;
        dragStart = null;
        dragCurrent = null;
        drawEditorCanvas();
        notify();
        return;
      }

      const nextMask = clampMask({
        x: Math.min(dragStart.x, endPt.x),
        y: Math.min(dragStart.y, endPt.y),
        w: dx,
        h: dy,
      });
      masks.push(nextMask);
      selectedIndex = masks.length - 1;
      dragStart = null;
      dragCurrent = null;
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    canvas.addEventListener("pointerup", finishPointerDrag);
    canvas.addEventListener("pointercancel", function () {
      dragStart = null;
      dragCurrent = null;
      drawEditorCanvas();
    });

    async function addKeyboardMask() {
      if (!sourceBitmap) return;
      const boxW = Math.max(40, Math.round(imageWidth * 0.34));
      const boxH = Math.max(28, Math.round(imageHeight * 0.12));
      const offset = (masks.length % 5) * 16;
      const nextMask = clampMask({
        x: Math.round((imageWidth - boxW) / 2) + offset,
        y: Math.round((imageHeight - boxH) / 2) + offset,
        w: boxW,
        h: boxH,
      });
      masks.push(nextMask);
      selectedIndex = masks.length - 1;
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    async function adjustSelectedMask(dx, dy, dw, dh) {
      if (!sourceBitmap || selectedIndex < 0 || selectedIndex >= masks.length) return;
      const cur = masks[selectedIndex];
      masks[selectedIndex] = clampMask({
        x: cur.x + dx,
        y: cur.y + dy,
        w: cur.w + dw,
        h: cur.h + dh,
      });
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    async function removeSelectedMask() {
      if (!sourceBitmap || selectedIndex < 0 || selectedIndex >= masks.length) return;
      masks.splice(selectedIndex, 1);
      selectedIndex = masks.length - 1;
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    async function undoMask() {
      if (!sourceBitmap || masks.length === 0) return;
      masks.pop();
      selectedIndex = masks.length - 1;
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    async function resetMasks() {
      if (!sourceBitmap) return;
      masks = [];
      selectedIndex = -1;
      drawEditorCanvas();
      await flattenToCleanBlob();
    }

    canvas.addEventListener("keydown", function (evt) {
      if (!sourceBitmap || selectedIndex < 0) return;
      const step = evt.shiftKey ? 24 : 8;
      if (evt.key === "ArrowUp") {
        evt.preventDefault();
        if (evt.ctrlKey || evt.altKey) adjustSelectedMask(0, 0, 0, -step);
        else adjustSelectedMask(0, -step, 0, 0);
      } else if (evt.key === "ArrowDown") {
        evt.preventDefault();
        if (evt.ctrlKey || evt.altKey) adjustSelectedMask(0, 0, 0, step);
        else adjustSelectedMask(0, step, 0, 0);
      } else if (evt.key === "ArrowLeft") {
        evt.preventDefault();
        if (evt.ctrlKey || evt.altKey) adjustSelectedMask(0, 0, -step, 0);
        else adjustSelectedMask(-step, 0, 0, 0);
      } else if (evt.key === "ArrowRight") {
        evt.preventDefault();
        if (evt.ctrlKey || evt.altKey) adjustSelectedMask(0, 0, step, 0);
        else adjustSelectedMask(step, 0, 0, 0);
      } else if (evt.key === "Delete" || evt.key === "Backspace") {
        evt.preventDefault();
        removeSelectedMask();
      }
    });

    return {
      loadFile: loadFile,
      addKeyboardMask: addKeyboardMask,
      adjustSelectedMask: adjustSelectedMask,
      removeSelectedMask: removeSelectedMask,
      undoMask: undoMask,
      resetMasks: resetMasks,
      clear: clear,
      getFinalBlob: function () {
        return finalBlob;
      },
      getPreviewUrl: function () {
        return finalPreviewUrl;
      },
    };
  }

  global.ScamShieldRedactor = {
    createRedactor: createRedactor,
    MAX_FINAL_BYTES: MAX_FINAL_BYTES,
    MAX_PIXELS: MAX_PIXELS,
  };
})(window);

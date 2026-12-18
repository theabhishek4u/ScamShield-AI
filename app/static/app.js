/* ScamShield AI — Main UI controller, local masking preview, state machine, and safe DOM rendering */
(function (global) {
  "use strict";

  const I18N = global.ScamShieldI18n;
  const RedactorLib = global.ScamShieldRedactor;

  const CLIENT_DEADLINE_MS = 25_000;
  const MAX_TEXT_LENGTH = 3000;

  let currentLang = "en";
  let activeTab = "text"; // "text" | "screenshot"
  let demoAccessCode = ""; // Memory-only; never persisted in localStorage/sessionStorage/URL
  let pendingSubmitAfterUnlock = false;
  let inFlightController = null;
  let activeRequestId = 0;
  let lastResult = null;
  let lastResultSourceType = "text";
  let lastMaskedText = "";
  let lastMaskedImageUrl = null;
  let redactor = null;

  // DOM references
  const els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  // Client-side mirrors of server privacy rules so "What will be sent" is accurate before consent
  function luhnValid(digits) {
    if (!/^\d{13,19}$/.test(digits)) return false;
    let total = 0;
    const rev = digits.split("").reverse();
    for (let i = 0; i < rev.length; i++) {
      let n = parseInt(rev[i], 10);
      if (i % 2 === 1) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      total += n;
    }
    return total % 10 === 0;
  }

  function containsSensitiveSecret(text) {
    const patterns = [
      /\b(?:otp|one[\s-]*time[\s-]*pass(?:word|code)?|upi[\s-]*pin|m[\s-]*pin|atm[\s-]*pin|pin|passcode)\b(?:\s*(?:is|hai|no\.?|number|code|:|=|-|—)){0,3}\s*[:=\-]?\s*\b\d{4,8}\b/i,
      /\b\d{4,8}\b\s*(?:is\s+(?:my|your|the)|hai)\s*(?:otp|upi[\s-]*pin|m[\s-]*pin|atm[\s-]*pin|pin|passcode)\b/i,
      /\b(?:cvv|cvc)\b(?:\s*(?:is|no\.?|:|=|-)){0,2}\s*\b\d{3,4}\b/i,
    ];
    for (let i = 0; i < patterns.length; i++) {
      if (patterns[i].test(text)) return true;
    }
    const cardRe = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
    let m;
    while ((m = cardRe.exec(text)) !== null) {
      const digits = m[0].replace(/[ -]/g, "");
      if (luhnValid(digits)) return true;
    }
    return false;
  }

  function maskContactDetails(text) {
    return text
      .replace(/\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/g, "[redacted-email]")
      .replace(/\b[A-Za-z0-9._\-]{2,}@[A-Za-z][A-Za-z0-9.\-]{1,}\b/g, "[redacted-upi]")
      .replace(/(?<!\d)\d{4}[\s\-]\d{4}[\s\-]\d{4}(?!\d)/g, "[redacted-id]")
      .replace(/(?<!\d)(?:\+91[\s\-]?|0)?[6-9]\d{9}(?!\d)|(?<!\d)\+\d{1,3}[\s\-]?\d{6,12}(?!\d)/g, "[redacted-phone]")
      .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, "[redacted-ifsc]")
      .replace(/(?<!\d)\d{9,18}(?!\d)/g, "[redacted-account]");
  }

  function showError(code) {
    const t = I18N.UI[currentLang];
    const msg = t.errors[code] || t.errors.UNKNOWN_ERROR;
    els.scannerError.textContent = msg;
    els.scannerError.dataset.errorCode = code;
    els.scannerError.hidden = false;
  }

  function clearError() {
    els.scannerError.textContent = "";
    delete els.scannerError.dataset.errorCode;
    els.scannerError.hidden = true;
  }

  function resetConsent() {
    els.consentCheckbox.checked = false;
    updateAnalyseAvailability();
  }

  function updatePreview() {
    const t = I18N.UI[currentLang];
    if (activeTab === "text") {
      els.previewImage.hidden = true;
      els.previewImage.removeAttribute("src");
      const trimmed = els.messageInput.value.trim();
      els.charCount.textContent = trimmed.length + " / " + MAX_TEXT_LENGTH;
      if (!trimmed) {
        els.previewText.textContent = t.previewEmptyText;
        els.previewNote.textContent = t.previewMaskedNotice;
        clearError();
      } else if (trimmed.length > MAX_TEXT_LENGTH) {
        els.previewText.textContent = t.previewEmptyText;
        els.previewNote.textContent = t.previewMaskedNotice;
        showError("TEXT_TOO_LONG");
      } else if (containsSensitiveSecret(trimmed)) {
        els.previewText.textContent = maskContactDetails(trimmed);
        els.previewNote.textContent = t.previewMaskedNotice;
        showError("SENSITIVE_SECRET_BLOCKED");
      } else {
        clearError();
        els.previewText.textContent = maskContactDetails(trimmed);
        els.previewNote.textContent = t.previewMaskedNotice;
      }
    } else {
      const blob = redactor ? redactor.getFinalBlob() : null;
      const previewUrl = redactor ? redactor.getPreviewUrl() : null;
      if (blob && previewUrl) {
        els.previewText.textContent = "";
        els.previewImage.src = previewUrl;
        els.previewImage.hidden = false;
        els.previewNote.textContent = t.previewFlattenedNotice;
      } else {
        els.previewImage.hidden = true;
        els.previewImage.removeAttribute("src");
        els.previewText.textContent = t.previewEmptyImage;
        els.previewNote.textContent = "";
      }
    }
    updateAnalyseAvailability();
  }

  function isInputValid() {
    if (activeTab === "text") {
      const trimmed = els.messageInput.value.trim();
      return (
        trimmed.length >= 1 &&
        trimmed.length <= MAX_TEXT_LENGTH &&
        !containsSensitiveSecret(trimmed)
      );
    }
    return Boolean(redactor && redactor.getFinalBlob());
  }

  function updateAnalyseAvailability() {
    const canSubmit =
      !inFlightController && isInputValid() && els.consentCheckbox.checked;
    els.analyseBtn.disabled = !canSubmit;
  }

  function switchTab(nextTab) {
    activeTab = nextTab;
    const isText = nextTab === "text";
    els.tabText.setAttribute("aria-selected", String(isText));
    els.tabScreenshot.setAttribute("aria-selected", String(!isText));
    els.panelText.hidden = !isText;
    els.panelScreenshot.hidden = isText;
    clearError();
    resetConsent();
    updatePreview();
  }

  function renderExamples() {
    const frag = document.createDocumentFragment();
    I18N.EXAMPLES.forEach(function (ex) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "example-chip";
      btn.dataset.exampleId = ex.id;
      btn.textContent = ex.label[currentLang];
      btn.addEventListener("click", function () {
        if (activeTab !== "text") {
          switchTab("text");
        }
        els.messageInput.value = ex.text;
        resetConsent();
        updatePreview();
        els.messageInput.focus();
      });
      frag.appendChild(btn);
    });
    els.examplesList.textContent = "";
    els.examplesList.appendChild(frag);
  }

  function riskIconSvg(risk) {
    if (risk === "high") return "⛔";
    if (risk === "caution") return "⚠";
    if (risk === "few_signals") return "✓";
    return "?";
  }

  // Safely highlight exact quotes using DOM text nodes and <mark> elements (zero innerHTML)
  function renderHighlightedMessage(container, text, quotes) {
    container.textContent = "";
    if (!text) return;
    const ranges = [];
    const lowerText = text.toLowerCase();

    quotes.forEach(function (q) {
      if (!q) return;
      const idx = lowerText.indexOf(q.toLowerCase());
      if (idx !== -1) {
        ranges.push({ start: idx, end: idx + q.length });
      }
    });

    ranges.sort(function (a, b) {
      return a.start - b.start;
    });

    // Merge or skip overlapping spans
    const cleanRanges = [];
    ranges.forEach(function (r) {
      if (
        cleanRanges.length === 0 ||
        r.start >= cleanRanges[cleanRanges.length - 1].end
      ) {
        cleanRanges.push(r);
      }
    });

    let cursor = 0;
    cleanRanges.forEach(function (r) {
      if (r.start > cursor) {
        container.appendChild(
          document.createTextNode(text.slice(cursor, r.start))
        );
      }
      const mark = document.createElement("mark");
      mark.appendChild(document.createTextNode(text.slice(r.start, r.end)));
      container.appendChild(mark);
      cursor = r.end;
    });

    if (cursor < text.length) {
      container.appendChild(document.createTextNode(text.slice(cursor)));
    }
  }

  function renderResult() {
    if (!lastResult) return;
    const t = I18N.UI[currentLang];

    els.resultRiskBadge.className = "risk-badge risk-" + lastResult.risk;
    els.resultRiskIcon.textContent = riskIconSvg(lastResult.risk);
    els.resultRiskLabel.textContent = t.risks[lastResult.risk] || lastResult.risk;
    els.resultCategory.textContent =
      t.categories[lastResult.category] || lastResult.category;

    els.unverifiedBanner.textContent = t.unverifiedBanner;
    els.resultSummary.textContent = lastResult.summary[currentLang];

    if (lastResult.risk === "few_signals") {
      els.resultContextNote.textContent = t.fewSignalsNote;
      els.resultContextNote.hidden = false;
    } else if (lastResult.risk === "unclear") {
      els.resultContextNote.textContent = t.unclearNote;
      els.resultContextNote.hidden = false;
    } else {
      els.resultContextNote.hidden = true;
    }

    const signals = Array.isArray(lastResult.signals) ? lastResult.signals : [];
    els.evidenceList.textContent = "";
    if (signals.length > 0) {
      els.evidenceSection.hidden = false;
      signals.forEach(function (sig) {
        const card = document.createElement("article");
        card.className = "evidence-card";

        if (lastResultSourceType === "image") {
          const tag = document.createElement("div");
          tag.className = "evidence-tag";
          tag.textContent = t.evidenceImageTag;
          card.appendChild(tag);
        }

        const quoteEl = document.createElement("div");
        quoteEl.className = "quote-pill";
        // Preserve evidence quote in its original language
        quoteEl.textContent = sig.quote;
        card.appendChild(quoteEl);

        const reasonEl = document.createElement("p");
        reasonEl.className = "evidence-reason";
        const strongPrefix = document.createElement("strong");
        strongPrefix.textContent = t.evidenceReasonLabel + " ";
        reasonEl.appendChild(strongPrefix);
        reasonEl.appendChild(
          document.createTextNode(sig.reason[currentLang] || sig.reason.en)
        );
        card.appendChild(reasonEl);

        els.evidenceList.appendChild(card);
      });
    } else {
      els.evidenceSection.hidden = true;
    }

    if (lastResultSourceType === "text" && lastMaskedText) {
      els.highlightedTextSection.hidden = false;
      els.maskedImageCompareSection.hidden = true;
      renderHighlightedMessage(
        els.highlightedTextBox,
        lastMaskedText,
        signals.map(function (s) {
          return s.quote;
        })
      );
    } else if (lastResultSourceType === "image" && lastMaskedImageUrl) {
      els.highlightedTextSection.hidden = true;
      els.maskedImageCompareSection.hidden = false;
      els.resultMaskedImage.src = lastMaskedImageUrl;
    } else {
      els.highlightedTextSection.hidden = true;
      els.maskedImageCompareSection.hidden = true;
    }

    els.nextActionsList.textContent = "";
    (lastResult.actions || []).forEach(function (act) {
      const li = document.createElement("li");
      li.textContent = act[currentLang] || act.en;
      els.nextActionsList.appendChild(li);
    });
  }

  function applyTranslations() {
    const t = I18N.UI[currentLang];
    document.documentElement.lang = currentLang;

    els.brandName.textContent = t.brandName;
    els.brandTag.textContent = t.brandTag;
    els.langToggleBtn.textContent = t.langToggle;
    els.langToggleBtn.setAttribute("aria-label", t.langToggleAria);
    els.headerPaidBtn.textContent = t.paidBtn;
    els.unlockStatusBtn.textContent = demoAccessCode
      ? t.unlockBtnUnlocked
      : t.unlockBtn;

    els.heroTitle.textContent = t.heroTitle;
    els.heroSubtitle.textContent = t.heroSubtitle;
    els.tabText.textContent = t.tabText;
    els.tabScreenshot.textContent = t.tabScreenshot;
    els.examplesTitle.textContent = t.examplesTitle;
    els.examplesHint.textContent = t.examplesHint;
    els.textLabel.textContent = t.textLabel;
    els.messageInput.placeholder = t.textPlaceholder;
    els.clearTextBtn.textContent = t.clearBtn;

    els.uploadPrompt.textContent = t.uploadPrompt;
    els.uploadDropHint.textContent = t.uploadDropHint;
    els.chooseImageBtn.textContent = t.chooseImageBtn;
    els.replaceImageBtn.textContent = t.replaceImageBtn;
    els.undoMaskBtn.textContent = t.undoMaskBtn;
    els.resetMasksBtn.textContent = t.resetMasksBtn;
    els.addMaskBtn.textContent = t.addKeyboardMaskBtn;
    els.maskHint.textContent = t.maskHint;
    els.sensitiveDocWarning.textContent = t.sensitiveDocWarning;
    els.keyboardMaskTitle.textContent = t.keyboardMaskTitle;

    els.maskUpBtn.textContent = t.maskMoveUp;
    els.maskDownBtn.textContent = t.maskMoveDown;
    els.maskLeftBtn.textContent = t.maskMoveLeft;
    els.maskRightBtn.textContent = t.maskMoveRight;
    els.maskWiderBtn.textContent = t.maskWider;
    els.maskNarrowerBtn.textContent = t.maskNarrower;
    els.maskTallerBtn.textContent = t.maskTaller;
    els.maskShorterBtn.textContent = t.maskShorter;
    els.maskRemoveBtn.textContent = t.maskRemove;

    els.previewTitle.textContent = t.previewTitle;
    els.consentLabel.textContent = t.consentLabel;
    els.analyseBtn.textContent = t.analyseBtn;
    els.resetAllBtn.textContent = t.resetAllBtn;
    els.analysingTitle.textContent = t.analysingTitle;
    els.analysingNote.textContent = t.analysingNote;
    els.cancelCheckBtn.textContent = t.cancelBtn;
    els.analysingResetBtn.textContent = t.resetAllBtn;

    els.evidenceHeading.textContent = t.evidenceHeading;
    els.highlightedTextHeading.textContent = t.highlightedTextHeading;
    els.maskedImageCompareHeading.textContent = t.maskedImageCompareHeading;
    els.nextActionsHeading.textContent = t.nextActionsHeading;
    els.checkAnotherBtn.textContent = t.checkAnotherBtn;
    els.warnFamilyBtn.textContent = t.warnFamilyBtn;
    els.resultPaidBtn.textContent = t.paidBtn;

    // Dialogs
    els.unlockTitle.textContent = t.unlockTitle;
    els.unlockDesc.textContent = t.unlockDesc;
    els.unlockCodeLabel.textContent = t.unlockCodeLabel;
    els.unlockSubmitBtn.textContent = t.unlockSubmitBtn;
    els.unlockCancelBtn.textContent = t.unlockCancelBtn;
    els.unlockCloseBtn.textContent = t.closeBtn;

    els.familyTitle.textContent = t.familyTitle;
    els.familyDesc.textContent = t.familyDesc;
    els.familyCopyBtn.textContent = t.familyCopyBtn;
    els.familyShareBtn.textContent = t.familyShareBtn;
    els.familyCloseBtn.textContent = t.closeBtn;

    els.helpTitle.textContent = t.helpTitle;
    els.helpOfflineTag.textContent = t.helpOfflineTag;
    els.helpUrgentLead.textContent = t.helpUrgentLead;
    els.helpBankTitle.textContent = t.helpBankTitle;
    els.helpBankDesc.textContent = t.helpBankDesc;
    els.help1930Title.textContent = t.help1930Title;
    els.help1930Desc.textContent = t.help1930Desc;
    els.help1930Btn.textContent = t.help1930Btn;
    els.helpPortalTitle.textContent = t.helpPortalTitle;
    els.helpPortalDesc.textContent = t.helpPortalDesc;
    els.helpPortalBtn.textContent = t.helpPortalBtn;
    els.helpEvidenceTitle.textContent = t.helpEvidenceTitle;
    els.helpEvidenceDesc.textContent = t.helpEvidenceDesc;
    els.helpNoGuarantee.textContent = t.helpNoGuarantee;
    els.helpCloseBtn.textContent = t.closeBtn;

    renderExamples();
    updatePreview();
    if (!els.scannerError.hidden && els.scannerError.dataset.errorCode) {
      showError(els.scannerError.dataset.errorCode);
    }
    if (!els.resultView.hidden && lastResult) {
      renderResult();
    }
    if (els.familyDialog.open) {
      refreshFamilyDraft();
    }
  }

  function setScreen(mode) {
    els.scannerView.hidden = mode !== "scanner";
    els.analysingView.hidden = mode !== "analysing";
    els.resultView.hidden = mode !== "result";
  }

  function revokeResultImageUrl() {
    if (lastMaskedImageUrl && lastMaskedImageUrl !== (redactor && redactor.getPreviewUrl())) {
      URL.revokeObjectURL(lastMaskedImageUrl);
    }
    lastMaskedImageUrl = null;
  }

  function resetAll() {
    activeRequestId += 1;
    if (inFlightController) {
      inFlightController.abort();
      inFlightController = null;
    }
    els.messageInput.value = "";
    els.screenshotInput.value = "";
    if (redactor) redactor.clear();
    revokeResultImageUrl();
    els.resultMaskedImage.removeAttribute("src");
    lastResult = null;
    lastMaskedText = "";
    clearError();
    resetConsent();
    setScreen("scanner");
    updatePreview();
    if (activeTab === "text") {
      els.messageInput.focus();
    } else {
      els.chooseImageBtn.focus();
    }
  }

  function refreshFamilyDraft() {
    const risk = lastResult ? lastResult.risk : "unclear";
    const category = lastResult ? lastResult.category : "unknown";
    const draft = I18N.getFamilyDraft(risk, category);
    els.familyDraftText.value = draft[currentLang] || draft.en;
    els.familyStatus.textContent = "";
    els.familyShareBtn.hidden = typeof navigator.share !== "function";
  }

  async function submitAnalysis() {
    if (inFlightController) return;
    if (!isInputValid() || !els.consentCheckbox.checked) {
      showError(isInputValid() ? "CONSENT_REQUIRED" : "EMPTY_INPUT");
      return;
    }
    if (!demoAccessCode) {
      pendingSubmitAfterUnlock = true;
      els.unlockCodeInput.value = "";
      els.unlockDialog.showModal();
      els.unlockCodeInput.focus();
      return;
    }

    clearError();
    const requestId = ++activeRequestId;
    const controller = new AbortController();
    inFlightController = controller;
    updateAnalyseAvailability();
    setScreen("analysing");

    const formData = new FormData();
    formData.append("consent", "true");

    let submittedMaskedText = "";
    let submittedImageUrl = null;
    const sourceType = activeTab === "text" ? "text" : "image";

    if (sourceType === "text") {
      submittedMaskedText = maskContactDetails(els.messageInput.value.trim());
      formData.append("text", submittedMaskedText);
    } else {
      const blob = redactor.getFinalBlob();
      const ext = blob.type === "image/png" ? "png" : "jpg";
      // Never transmit the original user filename
      formData.append("image", blob, "redacted." + ext);
      submittedImageUrl = URL.createObjectURL(blob);
    }

    const timeoutId = setTimeout(function () {
      controller.abort("CLIENT_TIMEOUT");
    }, CLIENT_DEADLINE_MS);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + demoAccessCode,
        },
        body: formData,
        signal: controller.signal,
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch (_jsonErr) {
        payload = null;
      }

      if (requestId !== activeRequestId) {
        if (submittedImageUrl) URL.revokeObjectURL(submittedImageUrl);
        return;
      }

      if (!response.ok) {
        if (submittedImageUrl) URL.revokeObjectURL(submittedImageUrl);
        const errCode = (payload && payload.code) || "SERVICE_UNAVAILABLE";
        if (response.status === 401) {
          demoAccessCode = "";
          els.unlockStatusBtn.textContent = I18N.UI[currentLang].unlockBtn;
        }
        setScreen("scanner");
        showError(errCode);
        return;
      }

      revokeResultImageUrl();
      lastResult = payload;
      lastResultSourceType = sourceType;
      lastMaskedText = submittedMaskedText;
      lastMaskedImageUrl = submittedImageUrl;
      renderResult();
      setScreen("result");
    } catch (err) {
      if (submittedImageUrl) URL.revokeObjectURL(submittedImageUrl);
      if (requestId !== activeRequestId) return;
      setScreen("scanner");
      if (controller.signal.aborted && controller.signal.reason === "CLIENT_TIMEOUT") {
        showError("CLIENT_TIMEOUT");
      } else if (err && err.name === "AbortError") {
        // Cancelled explicitly by user
      } else {
        showError("NETWORK_ERROR");
      }
    } finally {
      clearTimeout(timeoutId);
      if (inFlightController === controller) {
        inFlightController = null;
      }
      updateAnalyseAvailability();
    }
  }

  function init() {
    els.brandName = $("brand-name");
    els.brandTag = $("brand-tag");
    els.langToggleBtn = $("lang-toggle-btn");
    els.headerPaidBtn = $("header-paid-btn");
    els.unlockStatusBtn = $("unlock-status-btn");
    els.heroTitle = $("hero-title");
    els.heroSubtitle = $("hero-subtitle");

    els.scannerView = $("scanner-view");
    els.analysingView = $("analysing-view");
    els.resultView = $("result-view");

    els.tabText = $("tab-text");
    els.tabScreenshot = $("tab-screenshot");
    els.panelText = $("panel-text");
    els.panelScreenshot = $("panel-screenshot");

    els.examplesTitle = $("examples-title");
    els.examplesHint = $("examples-hint");
    els.examplesList = $("examples-list");

    els.textLabel = $("text-label");
    els.messageInput = $("message-input");
    els.charCount = $("char-count");
    els.clearTextBtn = $("clear-text-btn");

    els.dropZone = $("drop-zone");
    els.uploadPrompt = $("upload-prompt");
    els.uploadDropHint = $("upload-drop-hint");
    els.screenshotInput = $("screenshot-input");
    els.chooseImageBtn = $("choose-image-btn");
    els.sensitiveDocWarning = $("sensitive-doc-warning");
    els.editorArea = $("editor-area");
    els.imageMetaLine = $("image-meta-line");
    els.maskHint = $("mask-hint");
    els.addMaskBtn = $("add-mask-btn");
    els.undoMaskBtn = $("undo-mask-btn");
    els.resetMasksBtn = $("reset-masks-btn");
    els.replaceImageBtn = $("replace-image-btn");
    els.redactCanvas = $("redact-canvas");
    els.keyboardMaskTitle = $("keyboard-mask-title");
    els.keyboardMaskStatus = $("keyboard-mask-status");

    els.maskUpBtn = $("mask-up-btn");
    els.maskDownBtn = $("mask-down-btn");
    els.maskLeftBtn = $("mask-left-btn");
    els.maskRightBtn = $("mask-right-btn");
    els.maskWiderBtn = $("mask-wider-btn");
    els.maskNarrowerBtn = $("mask-narrower-btn");
    els.maskTallerBtn = $("mask-taller-btn");
    els.maskShorterBtn = $("mask-shorter-btn");
    els.maskRemoveBtn = $("mask-remove-btn");

    els.previewTitle = $("preview-title");
    els.previewText = $("preview-text");
    els.previewImage = $("preview-image");
    els.previewNote = $("preview-note");
    els.consentCheckbox = $("consent-checkbox");
    els.consentLabel = $("consent-label");
    els.analyseBtn = $("analyse-btn");
    els.resetAllBtn = $("reset-all-btn");
    els.scannerError = $("scanner-error");

    els.analysingTitle = $("analysing-title");
    els.analysingNote = $("analysing-note");
    els.cancelCheckBtn = $("cancel-check-btn");
    els.analysingResetBtn = $("analysing-reset-btn");

    els.resultRiskBadge = $("result-risk-badge");
    els.resultRiskIcon = $("result-risk-icon");
    els.resultRiskLabel = $("result-risk-label");
    els.resultCategory = $("result-category");
    els.unverifiedBanner = $("unverified-banner");
    els.resultSummary = $("result-summary");
    els.resultContextNote = $("result-context-note");
    els.evidenceSection = $("evidence-section");
    els.evidenceHeading = $("evidence-heading");
    els.evidenceList = $("evidence-list");
    els.highlightedTextSection = $("highlighted-text-section");
    els.highlightedTextHeading = $("highlighted-text-heading");
    els.highlightedTextBox = $("highlighted-text-box");
    els.maskedImageCompareSection = $("masked-image-compare-section");
    els.maskedImageCompareHeading = $("masked-image-compare-heading");
    els.resultMaskedImage = $("result-masked-image");
    els.nextActionsHeading = $("next-actions-heading");
    els.nextActionsList = $("next-actions-list");
    els.checkAnotherBtn = $("check-another-btn");
    els.warnFamilyBtn = $("warn-family-btn");
    els.resultPaidBtn = $("result-paid-btn");

    els.unlockDialog = $("unlock-dialog");
    els.unlockForm = $("unlock-form");
    els.unlockTitle = $("unlock-title");
    els.unlockDesc = $("unlock-desc");
    els.unlockCodeLabel = $("unlock-code-label");
    els.unlockCodeInput = $("unlock-code-input");
    els.unlockSubmitBtn = $("unlock-submit-btn");
    els.unlockCancelBtn = $("unlock-cancel-btn");
    els.unlockCloseBtn = $("unlock-close-btn");

    els.familyDialog = $("family-dialog");
    els.familyTitle = $("family-title");
    els.familyDesc = $("family-desc");
    els.familyDraftText = $("family-draft-text");
    els.familyStatus = $("family-status");
    els.familyCopyBtn = $("family-copy-btn");
    els.familyShareBtn = $("family-share-btn");
    els.familyCloseBtn = $("family-close-btn");

    els.helpDialog = $("help-dialog");
    els.helpTitle = $("help-title");
    els.helpOfflineTag = $("help-offline-tag");
    els.helpUrgentLead = $("help-urgent-lead");
    els.helpBankTitle = $("help-bank-title");
    els.helpBankDesc = $("help-bank-desc");
    els.help1930Title = $("help-1930-title");
    els.help1930Desc = $("help-1930-desc");
    els.help1930Btn = $("help-1930-btn");
    els.helpPortalTitle = $("help-portal-title");
    els.helpPortalDesc = $("help-portal-desc");
    els.helpPortalBtn = $("help-portal-btn");
    els.helpEvidenceTitle = $("help-evidence-title");
    els.helpEvidenceDesc = $("help-evidence-desc");
    els.helpNoGuarantee = $("help-no-guarantee");
    els.helpCloseBtn = $("help-close-btn");

    redactor = RedactorLib.createRedactor({
      canvas: els.redactCanvas,
      onError: function (code) {
        showError(code);
      },
      onStateChange: function (state) {
        const t = I18N.UI[currentLang];
        els.editorArea.hidden = !state.hasImage;
        if (state.hasImage) {
          els.imageMetaLine.textContent =
            state.width +
            "×" +
            state.height +
            " px • " +
            formatBytes(state.finalSizeBytes);
          els.undoMaskBtn.disabled = state.maskCount === 0;
          els.resetMasksBtn.disabled = state.maskCount === 0;
          const hasSelection = state.selectedIndex >= 0;
          document
            .querySelectorAll("#keyboard-mask-buttons button")
            .forEach(function (b) {
              b.disabled = !hasSelection;
            });
          els.keyboardMaskStatus.textContent = hasSelection
            ? t.maskSelectedLabel + " #" + (state.selectedIndex + 1)
            : t.maskNoneSelected;
        }
        if (activeTab === "screenshot") {
          resetConsent();
          updatePreview();
        }
      },
    });

    // Event bindings
    els.langToggleBtn.addEventListener("click", function () {
      currentLang = currentLang === "en" ? "hi" : "en";
      applyTranslations();
    });

    els.tabText.addEventListener("click", function () {
      switchTab("text");
    });
    els.tabScreenshot.addEventListener("click", function () {
      switchTab("screenshot");
    });

    // Arrow key navigation between tabs
    [els.tabText, els.tabScreenshot].forEach(function (tab) {
      tab.addEventListener("keydown", function (evt) {
        if (evt.key === "ArrowLeft" || evt.key === "ArrowRight") {
          evt.preventDefault();
          const next = activeTab === "text" ? "screenshot" : "text";
          switchTab(next);
          (next === "text" ? els.tabText : els.tabScreenshot).focus();
        }
      });
    });

    els.messageInput.addEventListener("input", function () {
      resetConsent();
      updatePreview();
    });

    els.clearTextBtn.addEventListener("click", function () {
      els.messageInput.value = "";
      clearError();
      resetConsent();
      updatePreview();
      els.messageInput.focus();
    });

    els.chooseImageBtn.addEventListener("click", function () {
      els.screenshotInput.click();
    });
    els.replaceImageBtn.addEventListener("click", function () {
      els.screenshotInput.click();
    });
    els.screenshotInput.addEventListener("change", function () {
      const file = els.screenshotInput.files && els.screenshotInput.files[0];
      if (file) {
        clearError();
        redactor.loadFile(file);
      }
      els.screenshotInput.value = "";
    });

    els.dropZone.addEventListener("dragover", function (evt) {
      evt.preventDefault();
      els.dropZone.classList.add("drag-over");
    });
    els.dropZone.addEventListener("dragleave", function () {
      els.dropZone.classList.remove("drag-over");
    });
    els.dropZone.addEventListener("drop", function (evt) {
      evt.preventDefault();
      els.dropZone.classList.remove("drag-over");
      const file =
        evt.dataTransfer && evt.dataTransfer.files && evt.dataTransfer.files[0];
      if (file) {
        clearError();
        redactor.loadFile(file);
      }
    });

    els.addMaskBtn.addEventListener("click", function () {
      redactor.addKeyboardMask();
    });
    els.undoMaskBtn.addEventListener("click", function () {
      redactor.undoMask();
    });
    els.resetMasksBtn.addEventListener("click", function () {
      redactor.resetMasks();
    });

    document
      .querySelectorAll("#keyboard-mask-buttons button")
      .forEach(function (btn) {
        btn.addEventListener("click", function () {
          const op = btn.dataset.maskOp;
          const step = 16;
          if (op === "up") redactor.adjustSelectedMask(0, -step, 0, 0);
          else if (op === "down") redactor.adjustSelectedMask(0, step, 0, 0);
          else if (op === "left") redactor.adjustSelectedMask(-step, 0, 0, 0);
          else if (op === "right") redactor.adjustSelectedMask(step, 0, 0, 0);
          else if (op === "wider") redactor.adjustSelectedMask(0, 0, step, 0);
          else if (op === "narrower") redactor.adjustSelectedMask(0, 0, -step, 0);
          else if (op === "taller") redactor.adjustSelectedMask(0, 0, 0, step);
          else if (op === "shorter") redactor.adjustSelectedMask(0, 0, 0, -step);
          else if (op === "remove") redactor.removeSelectedMask();
        });
      });

    els.consentCheckbox.addEventListener("change", updateAnalyseAvailability);
    els.analyseBtn.addEventListener("click", submitAnalysis);
    els.resetAllBtn.addEventListener("click", resetAll);
    els.analysingResetBtn.addEventListener("click", resetAll);
    els.checkAnotherBtn.addEventListener("click", resetAll);

    els.cancelCheckBtn.addEventListener("click", function () {
      activeRequestId += 1;
      if (inFlightController) {
        inFlightController.abort("USER_CANCEL");
        inFlightController = null;
      }
      setScreen("scanner");
      updateAnalyseAvailability();
    });

    // Unlock dialog
    els.unlockStatusBtn.addEventListener("click", function () {
      pendingSubmitAfterUnlock = false;
      els.unlockCodeInput.value = "";
      els.unlockDialog.showModal();
      els.unlockCodeInput.focus();
    });
    els.unlockForm.addEventListener("submit", function (evt) {
      evt.preventDefault();
      const entered = els.unlockCodeInput.value.trim();
      els.unlockCodeInput.value = "";
      if (!entered) return;
      demoAccessCode = entered;
      els.unlockDialog.close();
      els.unlockStatusBtn.textContent = I18N.UI[currentLang].unlockBtnUnlocked;
      if (pendingSubmitAfterUnlock) {
        pendingSubmitAfterUnlock = false;
        submitAnalysis();
      }
    });
    els.unlockCancelBtn.addEventListener("click", function () {
      pendingSubmitAfterUnlock = false;
      els.unlockCodeInput.value = "";
      els.unlockDialog.close();
    });
    els.unlockCloseBtn.addEventListener("click", function () {
      pendingSubmitAfterUnlock = false;
      els.unlockCodeInput.value = "";
      els.unlockDialog.close();
    });

    // Family warning dialog
    els.warnFamilyBtn.addEventListener("click", function () {
      refreshFamilyDraft();
      els.familyDialog.showModal();
      els.familyCopyBtn.focus();
    });
    els.familyCloseBtn.addEventListener("click", function () {
      els.familyDialog.close();
    });
    els.familyCopyBtn.addEventListener("click", async function () {
      const t = I18N.UI[currentLang];
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(els.familyDraftText.value);
          els.familyStatus.textContent = t.familyCopied;
          return;
        }
      } catch (_err) {}
      els.familyDraftText.select();
      els.familyStatus.textContent = t.familyShareUnavailable;
    });
    els.familyShareBtn.addEventListener("click", async function () {
      if (typeof navigator.share !== "function") return;
      try {
        await navigator.share({
          title: I18N.UI[currentLang].brandName,
          text: els.familyDraftText.value,
        });
      } catch (_err) {}
    });

    // Offline emergency help dialog
    function openHelp() {
      els.helpDialog.showModal();
      els.helpCloseBtn.focus();
    }
    els.headerPaidBtn.addEventListener("click", openHelp);
    els.resultPaidBtn.addEventListener("click", openHelp);
    els.helpCloseBtn.addEventListener("click", function () {
      els.helpDialog.close();
    });

    applyTranslations();
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);

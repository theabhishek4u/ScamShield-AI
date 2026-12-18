/* ScamShield AI — Bilingual (English / हिन्दी) UI copy, reviewed family drafts, and offline help */
(function (global) {
  "use strict";

  const EXAMPLES = [
    {
      id: "01",
      label: { en: "Job offer fee", hi: "नौकरी की फीस" },
      text: "Congratulations! Pay ₹999 within 10 minutes to confirm your job.",
    },
    {
      id: "02",
      label: { en: "Video call arrest", hi: "वीडियो कॉल गिरफ़्तारी" },
      text: "Police video verification. Transfer money now or face arrest.",
    },
    {
      id: "03",
      label: { en: "KYC expiry OTP", hi: "KYC समाप्त OTP" },
      text: "Aaj KYC expire hoga. Account bachane ke liye OTP bhejo.",
    },
    {
      id: "04",
      label: { en: "UPI refund PIN", hi: "UPI रिफंड PIN" },
      text: "Refund लेने के लिए अपना UPI PIN हमें भेजें।",
    },
    {
      id: "05",
      label: { en: "Prize processing fee", hi: "इनाम की फीस" },
      text: "You won a car. Send a processing fee to claim it today.",
    },
    {
      id: "13",
      label: { en: "College lab notice", hi: "कॉलेज लैब सूचना" },
      text: "Tomorrow's lab starts at 10 AM in room 204.",
    },
  ];

  const UI = {
    en: {
      brandName: "ScamShield AI",
      brandTag: "Detect early. Act safely.",
      langToggle: "हिन्दी",
      langToggleAria: "Switch interface language to Hindi",
      paidBtn: "I already paid",
      unlockBtn: "Demo code",
      unlockBtnUnlocked: "Demo code set",
      heroTitle: "Is this message trying to rush you?",
      heroSubtitle:
        "Paste a suspicious SMS, WhatsApp, or email text, or review a screenshot locally before sharing.",
      tabText: "Text",
      tabScreenshot: "Screenshot",
      examplesTitle: "Try an example",
      examplesHint: "Loads an editable sample without running a scan.",
      textLabel: "Paste or type the suspicious message",
      textPlaceholder:
        "Paste SMS, WhatsApp, or email text here (Hindi, Hinglish, or English)…",
      clearBtn: "Clear",
      uploadPrompt: "Choose a PNG or JPEG screenshot (max 2 MiB, 4 MP)",
      uploadDropHint: "Or drag and drop one image file here",
      chooseImageBtn: "Choose screenshot",
      replaceImageBtn: "Replace",
      undoMaskBtn: "Undo mask",
      resetMasksBtn: "Reset masks",
      addKeyboardMaskBtn: "Add black box",
      maskHint:
        "Draw black boxes with mouse or touch, or use keyboard controls to hide personal details. Automatic detection is not promised and may miss details.",
      sensitiveDocWarning:
        "Do not upload Aadhaar, PAN, bank statements, passbooks, or visible PINs/OTPs. Cover any personal names, numbers, QR codes, or faces first.",
      keyboardMaskTitle: "Keyboard mask controls",
      maskNoneSelected: "No mask selected. Add a black box or drag on the image.",
      maskSelectedLabel: "Selected black box",
      maskMoveUp: "Up",
      maskMoveDown: "Down",
      maskMoveLeft: "Left",
      maskMoveRight: "Right",
      maskWider: "Wider",
      maskNarrower: "Narrower",
      maskTaller: "Taller",
      maskShorter: "Shorter",
      maskRemove: "Remove box",
      previewTitle: "What will be sent",
      previewEmptyText: "Your trimmed and contact-masked preview will appear here.",
      previewEmptyImage: "Your flattened, metadata-free screenshot preview will appear here.",
      previewMaskedNotice:
        "Phone numbers, emails, UPI handles, and long account numbers are masked locally. Real OTPs, PINs, and card numbers are blocked.",
      previewFlattenedNotice:
        "Metadata stripped and black masks burned into new pixels. Only this flattened image will be sent.",
      consentLabel:
        "I checked the preview above and agree to send only this redacted version for AI scam analysis.",
      analyseBtn: "Analyse",
      resetAllBtn: "Reset",
      analysingTitle: "Checking for pressure and unusual requests…",
      analysingNote:
        "You can cancel below to stop waiting in this browser. Cancellation does not refund an already started server call.",
      cancelBtn: "Cancel check",
      unverifiedBanner: "Sender identity has not been verified.",
      evidenceHeading: "What stands out",
      evidenceImageTag: "AI-read text",
      evidenceReasonLabel: "Why this matters:",
      highlightedTextHeading: "Masked message with highlighted phrases",
      maskedImageCompareHeading: "Masked screenshot sent for review",
      nextActionsHeading: "Safe next steps",
      fewSignalsNote:
        "What remains unknown: sender identity, true phone/domain ownership, and off-message context are not verified.",
      unclearNote:
        "The content is too short or unreadable to assess safely. Try a clearer crop or more non-sensitive context.",
      checkAnotherBtn: "Check another message",
      warnFamilyBtn: "Warn my family",
      unlockTitle: "Enter demo access code",
      unlockDesc:
        "Live AI analysis requires a judge/demo access code. It stays in browser memory only and is cleared on refresh or reset. Offline emergency help always stays open.",
      unlockCodeLabel: "Access code",
      unlockSubmitBtn: "Unlock & continue",
      unlockCancelBtn: "Cancel",
      familyTitle: "Warn your family safely",
      familyDesc:
        "This template alert leaves out the original scam text, phone numbers, amounts, links, and screenshots.",
      familyCopyBtn: "Copy message",
      familyShareBtn: "Share…",
      familyCopied: "Copied to clipboard.",
      familyShareUnavailable: "Use Copy message or select the text below to share.",
      closeBtn: "Close",
      helpTitle: "If you already paid or shared details",
      helpOfflineTag: "Works offline anytime • No login needed",
      helpUrgentLead:
        "Act fast through official channels only. Never call numbers or open links written inside the suspicious message.",
      helpBankTitle: "1. Contact your bank immediately",
      helpBankDesc:
        "Open your bank's official app or call the customer care number printed on the back of your debit/credit card to freeze cards, UPI, or net banking.",
      help1930Title: "2. Call India's 1930 Cyber Fraud Helpline",
      help1930Desc:
        "Report financial fraud right away so authorities can attempt to trace or hold the transfer.",
      help1930Btn: "Call 1930",
      helpPortalTitle: "3. File a report on cybercrime.gov.in",
      helpPortalDesc:
        "Submit a complaint on the official National Cyber Crime Reporting Portal.",
      helpPortalBtn: "Open cybercrime.gov.in",
      helpEvidenceTitle: "4. Preserve evidence privately",
      helpEvidenceDesc:
        "Save transaction reference numbers (UTR), timestamps, and screenshots privately. Do not forward the scam message as-is.",
      helpNoGuarantee:
        "Acting quickly helps response teams, though recovery of money is not guaranteed.",
      risks: {
        high: "High risk",
        caution: "Caution",
        few_signals: "Few signals",
        unclear: "Unclear",
      },
      categories: {
        job_fee: "Job fee request",
        impersonation: "Authority / impersonation",
        kyc: "KYC / account scare",
        upi: "UPI / payment request",
        lottery: "Prize / parcel lure",
        other: "Suspicious request",
        unknown: "Unverified / unclear",
      },
      errors: {
        INVALID_ACCESS: "Demo access code was invalid or missing. Enter a valid code to run live AI checks.",
        FILE_TOO_LARGE: "Screenshot exceeds the 2 MiB limit even after compression. Try a tighter crop.",
        UNSUPPORTED_MEDIA_TYPE: "Only static PNG or JPEG screenshots are supported.",
        IMAGE_DIMENSIONS_EXCEEDED: "Image dimensions exceed 4 million pixels.",
        IMAGE_PIXELS_EXCEEDED: "Image resolution is too large to process safely.",
        CORRUPT_IMAGE: "This file could not be read as a valid PNG or JPEG image.",
        ANIMATED_IMAGE_UNSUPPORTED: "Animated images are not supported. Upload a single static PNG or JPEG.",
        EMPTY_INPUT: "Enter a message or upload a screenshot before checking.",
        TEXT_TOO_LONG: "Message exceeds the 3,000-character limit.",
        SENSITIVE_SECRET_BLOCKED:
          "Blocked locally/server-side: remove real OTPs, PINs, CVVs, or card numbers before sending.",
        CONSENT_REQUIRED: "Please review the preview and tick the consent box first.",
        CONFLICTING_INPUTS: "Send either text or one screenshot per scan, not both.",
        RATE_LIMITED: "Too many checks in one minute. Wait a moment and try again.",
        QUOTA_EXCEEDED: "Monthly demo scan limit reached. Offline emergency help remains available.",
        INPUT_TOKEN_LIMIT: "Input exceeds the 2,000-token limit. Shorten text or crop the screenshot.",
        SERVICE_UNAVAILABLE: "AI analysis service is currently unavailable. Use the safe steps or emergency help.",
        MODEL_TIMEOUT: "The check took longer than 20 seconds and stopped. Try a shorter message or clearer crop.",
        CLIENT_TIMEOUT: "Browser request timed out after 25 seconds. Please try again or use offline help.",
        NETWORK_ERROR: "Network error while contacting the server. Emergency help still works offline.",
        UNKNOWN_ERROR: "Unexpected error. Try again or use offline verification steps.",
      },
    },
    hi: {
      brandName: "ScamShield AI",
      brandTag: "जल्दी पहचानें। सुरक्षित कदम उठाएँ।",
      langToggle: "English",
      langToggleAria: "भाषा बदलकर अंग्रेज़ी करें",
      paidBtn: "मैंने पैसे भेज दिए हैं",
      unlockBtn: "डेमो कोड",
      unlockBtnUnlocked: "डेमो कोड दर्ज है",
      heroTitle: "क्या यह मैसेज आप पर दबाव बना रहा है?",
      heroSubtitle:
        "संदिग्ध SMS, WhatsApp या ईमेल टेक्स्ट चिपकाएँ, या भेजने से पहले स्क्रीनशॉट से निजी जानकारी छिपाएँ।",
      tabText: "टेक्स्ट",
      tabScreenshot: "स्क्रीनशॉट",
      examplesTitle: "उदाहरण आज़माएँ",
      examplesHint: "यह केवल संपादन योग्य उदाहरण भरता है, अपने-आप स्कैन नहीं करता।",
      textLabel: "संदिग्ध मैसेज यहाँ लिखें या चिपकाएँ",
      textPlaceholder:
        "SMS, WhatsApp या ईमेल का टेक्स्ट यहाँ चिपकाएँ (हिन्दी, हिंग्लिश या अंग्रेज़ी)…",
      clearBtn: "साफ़ करें",
      uploadPrompt: "एक PNG या JPEG स्क्रीनशॉट चुनें (अधिकतम 2 MiB, 4 MP)",
      uploadDropHint: "या एक तस्वीर यहाँ खींचकर छोड़ें",
      chooseImageBtn: "स्क्रीनशॉट चुनें",
      replaceImageBtn: "बदलें",
      undoMaskBtn: "अंतिम बॉक्स हटाएँ",
      resetMasksBtn: "सभी बॉक्स हटाएँ",
      addKeyboardMaskBtn: "काला बॉक्स जोड़ें",
      maskHint:
        "निजी जानकारी छिपाने के लिए माउस/टच से काले बॉक्स खींचें या कीबोर्ड कंट्रोल इस्तेमाल करें। ऑटो-डिटेक्शन की गारंटी नहीं है।",
      sensitiveDocWarning:
        "आधार, पैन, बैंक स्टेटमेंट, पासबुक या असली OTP/PIN अपलोड न करें। नाम, नंबर, QR कोड और चेहरा पहले ढकें।",
      keyboardMaskTitle: "कीबोर्ड से बॉक्स संभालें",
      maskNoneSelected: "कोई बॉक्स चुना नहीं है। 'काला बॉक्स जोड़ें' दबाएँ या तस्वीर पर खींचें।",
      maskSelectedLabel: "चुना गया काला बॉक्स",
      maskMoveUp: "ऊपर",
      maskMoveDown: "नीचे",
      maskMoveLeft: "बाएँ",
      maskMoveRight: "दाएँ",
      maskWider: "चौड़ा करें",
      maskNarrower: "सँकरा करें",
      maskTaller: "ऊँचा करें",
      maskShorter: "छोटा करें",
      maskRemove: "बॉक्स हटाएँ",
      previewTitle: "जाँच के लिए क्या भेजा जाएगा",
      previewEmptyText: "काट-छाँट और संपर्क छिपाने के बाद प्रीव्यू यहाँ दिखेगा।",
      previewEmptyImage: "बिना मेटाडेटा वाला नया फ्लैट स्क्रीनशॉट प्रीव्यू यहाँ दिखेगा।",
      previewMaskedNotice:
        "फोन नंबर, ईमेल, UPI आईडी और लंबे खाता नंबर यहीं छिपा दिए जाते हैं। असली OTP, PIN और कार्ड नंबर भेजना ब्लॉक है।",
      previewFlattenedNotice:
        "मेटाडेटा हटा दिया गया है और काले बॉक्स पिक्सल में जोड़ दिए गए हैं। केवल यही नई तस्वीर भेजी जाएगी।",
      consentLabel:
        "मैंने ऊपर दिखाया गया प्रीव्यू देख लिया है और केवल इसी छिपे हुए रूप को AI जाँच के लिए भेजने की सहमति देता/देती हूँ।",
      analyseBtn: "जाँच करें",
      resetAllBtn: "रीसेट करें",
      analysingTitle: "दबाव और संदिग्ध माँगों की जाँच हो रही है…",
      analysingNote:
        "आप नीचे रद्द करके ब्राउज़र में इंतज़ार बंद कर सकते हैं। सर्वर पर शुरू हो चुकी कॉल का कोटा वापस नहीं होता।",
      cancelBtn: "जाँच रोकें",
      unverifiedBanner: "भेजने वाले की पहचान सत्यापित नहीं हुई है।",
      evidenceHeading: "मुख्य संदिग्ध बातें",
      evidenceImageTag: "AI द्वारा पढ़ा गया टेक्स्ट",
      evidenceReasonLabel: "यह क्यों महत्वपूर्ण है:",
      highlightedTextHeading: "छिपाया गया मैसेज और चिह्नित शब्द",
      maskedImageCompareHeading: "जाँच के लिए भेजा गया स्क्रीनशॉट",
      nextActionsHeading: "सुरक्षित अगले कदम",
      fewSignalsNote:
        "अभी क्या अज्ञात है: भेजने वाले की असली पहचान, नंबर/डोमेन का मालिक और मैसेज से बाहर का संदर्भ सत्यापित नहीं है।",
      unclearNote:
        "सुरक्षित निष्कर्ष के लिए सामग्री बहुत कम या अस्पष्ट है। बिना निजी जानकारी के साफ़ क्रॉप या अधिक संदर्भ दें।",
      checkAnotherBtn: "दूसरा मैसेज जाँचें",
      warnFamilyBtn: "परिवार को सतर्क करें",
      unlockTitle: "डेमो एक्सेस कोड दर्ज करें",
      unlockDesc:
        "लाइव AI जाँच के लिए जज/डेमो कोड ज़रूरी है। यह केवल ब्राउज़र की मेमोरी में रहता है और रीफ्रेश या रीसेट पर हट जाता है। आपातकालीन मदद हमेशा खुली है।",
      unlockCodeLabel: "एक्सेस कोड",
      unlockSubmitBtn: "अनलॉक करें और आगे बढ़ें",
      unlockCancelBtn: "रद्द करें",
      familyTitle: "परिवार को सुरक्षित तरीके से सतर्क करें",
      familyDesc:
        "इस संदेश में मूल स्कैम टेक्स्ट, नंबर, रकम, लिंक या स्क्रीनशॉट शामिल नहीं किया जाता है।",
      familyCopyBtn: "संदेश कॉपी करें",
      familyShareBtn: "शेयर करें…",
      familyCopied: "क्लिपबोर्ड पर कॉपी हो गया।",
      familyShareUnavailable: "नीचे दिया टेक्स्ट चुनें या कॉपी बटन दबाएँ।",
      closeBtn: "बंद करें",
      helpTitle: "अगर आपने पैसे भेज दिए हैं या जानकारी साझा कर दी है",
      helpOfflineTag: "इंटरनेट/AI के बिना भी उपलब्ध • लॉगिन ज़रूरी नहीं",
      helpUrgentLead:
        "तुरंत केवल आधिकारिक तरीकों से मदद लें। संदिग्ध मैसेज में दिए गए नंबर या लिंक कभी न खोलें।",
      helpBankTitle: "1. तुरंत अपने बैंक से संपर्क करें",
      helpBankDesc:
        "बैंक के आधिकारिक ऐप या अपने कार्ड के पीछे लिखे कस्टमर केयर नंबर पर कॉल करके कार्ड, UPI या नेट बैंकिंग ब्लॉक करवाएँ।",
      help1930Title: "2. भारत की 1930 साइबर फ्रॉड हेल्पलाइन पर कॉल करें",
      help1930Desc:
        "आर्थिक धोखाधड़ी की तुरंत सूचना दें ताकि लेन-देन को रोकने या ट्रेस करने की कोशिश की जा सके।",
      help1930Btn: "1930 पर कॉल करें",
      helpPortalTitle: "3. cybercrime.gov.in पर शिकायत दर्ज करें",
      helpPortalDesc:
        "आधिकारिक राष्ट्रीय साइबर क्राइम रिपोर्टिंग पोर्टल पर जाकर रिपोर्ट दर्ज करें।",
      helpPortalBtn: "cybercrime.gov.in खोलें",
      helpEvidenceTitle: "4. सबूत निजी तौर पर सुरक्षित रखें",
      helpEvidenceDesc:
        "UTR / ट्रांज़ैक्शन आईडी, समय और स्क्रीनशॉट अपने पास सुरक्षित रखें। मूल स्कैम मैसेज आगे न भेजें।",
      helpNoGuarantee:
        "जल्दी कार्रवाई से मदद की संभावना बढ़ती है, लेकिन पैसे वापस मिलने की गारंटी नहीं है।",
      risks: {
        high: "उच्च जोखिम",
        caution: "सावधानी",
        few_signals: "कम संकेत",
        unclear: "अस्पष्ट",
      },
      categories: {
        job_fee: "नौकरी के नाम पर फीस",
        impersonation: "अधिकारी / फर्जी पहचान",
        kyc: "KYC / खाता बंद होने का डर",
        upi: "UPI / पेमेंट माँग",
        lottery: "इनाम / पार्सल का लालच",
        other: "संदिग्ध माँग",
        unknown: "असत्यापित / अस्पष्ट",
      },
      errors: {
        INVALID_ACCESS: "डेमो एक्सेस कोड गलत या गायब है। लाइव AI जाँच के लिए सही कोड डालें।",
        FILE_TOO_LARGE: "कम्प्रेशन के बाद भी स्क्रीनशॉट 2 MiB से बड़ा है। थोड़ा छोटा क्रॉप अपलोड करें।",
        UNSUPPORTED_MEDIA_TYPE: "केवल स्थिर PNG या JPEG स्क्रीनशॉट ही स्वीकार किए जाते हैं।",
        IMAGE_DIMENSIONS_EXCEEDED: "तस्वीर का आकार 40 लाख पिक्सल से अधिक है।",
        IMAGE_PIXELS_EXCEEDED: "तस्वीर का रिज़ॉल्यूशन बहुत बड़ा है।",
        CORRUPT_IMAGE: "यह फ़ाइल सही PNG या JPEG तस्वीर के रूप में पढ़ी नहीं जा सकी।",
        ANIMATED_IMAGE_UNSUPPORTED: "एनिमेटेड तस्वीरें समर्थित नहीं हैं। एक स्थिर PNG या JPEG चुनें।",
        EMPTY_INPUT: "जाँच से पहले मैसेज लिखें या स्क्रीनशॉट चुनें।",
        TEXT_TOO_LONG: "मैसेज 3,000 अक्षरों की सीमा से अधिक है।",
        SENSITIVE_SECRET_BLOCKED:
          "भेजने से पहले असली OTP, PIN, CVV या कार्ड नंबर हटा दें।",
        CONSENT_REQUIRED: "कृपया पहले प्रीव्यू जाँचें और सहमति बॉक्स पर टिक करें।",
        CONFLICTING_INPUTS: "एक बार में केवल टेक्स्ट या केवल एक स्क्रीनशॉट ही भेजें।",
        RATE_LIMITED: "एक मिनट में बहुत अधिक प्रयास हुए। थोड़ा रुककर दोबारा कोशिश करें।",
        QUOTA_EXCEEDED: "मासिक डेमो सीमा पूरी हो गई है। आपातकालीन मदद अभी भी उपलब्ध है।",
        INPUT_TOKEN_LIMIT: "इनपुट 2,000 टोकन सीमा से बड़ा है। टेक्स्ट छोटा करें या क्रॉप करें।",
        SERVICE_UNAVAILABLE: "AI सेवा अभी उपलब्ध नहीं है। नीचे दिए सुरक्षित कदम या हेल्पलाइन देखें।",
        MODEL_TIMEOUT: "जाँच में 20 सेकंड से ज़्यादा समय लगा। छोटा टेक्स्ट या साफ़ क्रॉप आज़माएँ।",
        CLIENT_TIMEOUT: "ब्राउज़र अनुरोध 25 सेकंड में समाप्त हो गया। कृपया पुनः प्रयास करें।",
        NETWORK_ERROR: "सर्वर से संपर्क करने में नेटवर्क त्रुटि। आपातकालीन मदद ऑफ़लाइन भी काम करती है।",
        UNKNOWN_ERROR: "अनपेक्षित त्रुटि। दोबारा प्रयास करें या आधिकारिक चैनल से खुद जाँचें।",
      },
    },
  };

  // Locally reviewed family warning drafts (never contain original scam text, amounts, links, or phone numbers)
  const FAMILY_DRAFTS = {
    job_fee: {
      en: "Alert for family: If any message demands an urgent fee to confirm a job offer, pause and verify on the company's official website before paying.",
      hi: "अगर नौकरी पक्की करने के लिए तुरंत पैसे माँगे जाएँ, तो रुकें। कंपनी की आधिकारिक वेबसाइट से खुद जाँच करें।",
    },
    impersonation: {
      en: "Alert for family: Indian police, courts, and government officers do not ask for money or conduct arrests over video calls. Stay calm and check with family first.",
      hi: "परिवार के लिए सतर्कता: पुलिस, कोर्ट या सरकारी अधिकारी वीडियो कॉल पर पैसे नहीं माँगते और न गिरफ़्तारी करते हैं। घबराएँ नहीं, पहले घर में बात करें।",
    },
    kyc: {
      en: "Alert for family: Banks and telecom companies do not ask for OTPs, PINs, or urgent links to stop KYC expiry. Always check inside the official app.",
      hi: "परिवार के लिए सतर्कता: बैंक या कंपनी KYC बचाने के लिए कभी OTP, PIN या लिंक पर क्लिक करने को नहीं कहती। हमेशा आधिकारिक ऐप में ही जाँचें।",
    },
    upi: {
      en: "Alert for family: You never need to enter a UPI PIN or approve a collect request to receive money or a refund. Decline unknown payment prompts.",
      hi: "परिवार के लिए सतर्कता: पैसे या रिफंड पाने के लिए कभी UPI PIN डालने की ज़रूरत नहीं होती। अनजान पेमेंट रिक्वेस्ट तुरंत रद्द करें।",
    },
    lottery: {
      en: "Alert for family: Unexpected prize or held-parcel messages asking for fees or unknown links are common traps. Never pay to claim a surprise reward.",
      hi: "परिवार के लिए सतर्कता: अनजान इनाम या पार्सल छुड़ाने के नाम पर फीस या लिंक भेजने वाले मैसेज धोखा हो सकते हैं। बिना जाँचे कोई भुगतान न करें।",
    },
    other: {
      en: "Alert for family: Messages creating sudden urgency, secrecy, or asking for codes/money should be verified directly through a trusted official channel.",
      hi: "परिवार के लिए सतर्कता: जो मैसेज जल्दबाज़ी, डर या गोपनीयता का दबाव बनाएँ और पैसे या कोड माँगें, उनकी आधिकारिक स्रोत से पुष्टि किए बिना भरोसा न करें।",
    },
    neutral: {
      en: "Safety reminder for family: Always verify unexpected links, fees, or code requests through an official website or a known saved number before acting.",
      hi: "परिवार के लिए सुरक्षा संदेश: किसी भी अनजान मैसेज में लिंक, पैसे या कोड की बात हो, तो कोई कदम उठाने से पहले आधिकारिक वेबसाइट या सेव किए गए नंबर से खुद जाँचें।",
    },
  };

  function getFamilyDraft(risk, category) {
    if (risk === "few_signals" || risk === "unclear" || !FAMILY_DRAFTS[category]) {
      return FAMILY_DRAFTS.neutral;
    }
    return FAMILY_DRAFTS[category];
  }

  global.ScamShieldI18n = {
    EXAMPLES: EXAMPLES,
    UI: UI,
    FAMILY_DRAFTS: FAMILY_DRAFTS,
    getFamilyDraft: getFamilyDraft,
  };
})(window);

"""Locally reviewed bilingual advice, fallback summaries, and family warning templates.

Never allow model-generated links or phone numbers in responses. All actionable
next steps and family-warning drafts come strictly from these reviewed templates.
"""

from __future__ import annotations

from app.schemas import LocalizedText, RiskLevel, ScamCategory

UNAVAILABLE_SUMMARY = LocalizedText(
    en="Could not clearly verify this message right now.",
    hi="अभी इस मैसेज की स्पष्ट जाँच नहीं हो सकी।",
)

UNVERIFIED_QUOTE_SUMMARY = LocalizedText(
    en="Evidence could not be matched to the message text. Review carefully before acting.",
    hi="मैसेज में स्पष्ट प्रमाण मेल नहीं खाया। कोई कदम उठाने से पहले सावधानी से जाँचें।",
)

MISSING_EVIDENCE_SUMMARY = LocalizedText(
    en="Content was unclear or incomplete. Share a clearer crop or more context without secrets.",
    hi="संदेश स्पष्ट या पूरा नहीं है। बिना निजी जानकारी के साफ़ तस्वीर या अधिक संदर्भ दें।",
)

# Reviewed action templates keyed by (risk, category) with safe fallbacks.
ACTION_TEMPLATES: dict[tuple[RiskLevel, ScamCategory], list[LocalizedText]] = {
    ("high", "job_fee"): [
        LocalizedText(
            en="Check the employer's official careers page independently.",
            hi="कंपनी की आधिकारिक करियर वेबसाइट पर खुद जाँच करें।",
        ),
        LocalizedText(
            en="Do not pay any registration, training, or confirmation fee.",
            hi="नौकरी पक्की करने के लिए कोई भी रजिस्ट्रेशन या फीस न दें।",
        ),
    ],
    ("high", "impersonation"): [
        LocalizedText(
            en="Hang up or stop replying; Indian police or courts never verify or settle cases via video call payment.",
            hi="जवाब न दें; पुलिस या कोर्ट वीडियो कॉल पर पैसे माँगकर जाँच नहीं करते।",
        ),
        LocalizedText(
            en="Verify with a trusted family member or official local helpline before taking any step.",
            hi="कोई भी कदम उठाने से पहले परिवार के किसी भरोसेमंद सदस्य या आधिकारिक हेल्पलाइन से जाँचें।",
        ),
    ],
    ("high", "kyc"): [
        LocalizedText(
            en="Never share OTPs or click KYC links from messages; check status inside your bank's official app.",
            hi="मैसेज में OTP न भेजें और लिंक न खोलें; बैंक के आधिकारिक ऐप से ही KYC जाँचें।",
        ),
        LocalizedText(
            en="Call your bank using the official number printed on the back of your card.",
            hi="संदेह हो तो अपने कार्ड के पीछे लिखे बैंक के आधिकारिक नंबर पर कॉल करें।",
        ),
    ],
    ("high", "upi"): [
        LocalizedText(
            en="Never enter or share your UPI PIN to receive money or a refund.",
            hi="पैसे या रिफंड पाने के लिए कभी भी अपना UPI PIN दर्ज न करें और न किसी को बताएँ।",
        ),
        LocalizedText(
            en="Decline unexpected collect requests and check refunds inside the official app.",
            hi="अनजान पेमेंट रिक्वेस्ट अस्वीकार करें और रिफंड की जाँच आधिकारिक ऐप में ही करें।",
        ),
    ],
    ("high", "lottery"): [
        LocalizedText(
            en="Do not pay any tax, delivery, or processing fee to claim an unexpected prize.",
            hi="अनजान इनाम पाने के लिए कोई टैक्स, डिलीवरी या प्रोसेसिंग फीस न दें।",
        ),
        LocalizedText(
            en="Ignore urgent deadlines and do not share bank or ID details.",
            hi="जल्दबाज़ी के दबाव में न आएँ और बैंक या पहचान की जानकारी साझा न करें।",
        ),
    ],
    ("high", "other"): [
        LocalizedText(
            en="Pause and do not send money, OTPs, or PINs under urgency or threat.",
            hi="रुकें और जल्दबाज़ी या डर के दबाव में पैसे, OTP या PIN न भेजें।",
        ),
        LocalizedText(
            en="Verify the request independently through an official app or trusted contact.",
            hi="किसी भी कदम से पहले आधिकारिक ऐप या भरोसेमंद व्यक्ति से खुद जाँच करें।",
        ),
    ],
    ("caution", "job_fee"): [
        LocalizedText(
            en="Avoid moving to private chats; verify the recruiter on the company's official website.",
            hi="निजी चैट पर जाने से बचें; कंपनी की आधिकारिक वेबसाइट पर भर्ती की पुष्टि करें।",
        ),
    ],
    ("caution", "impersonation"): [
        LocalizedText(
            en="Confirm the sender's identity by calling their known saved number independently.",
            hi="मैसेज भेजने वाले की पहचान उनके पुराने सेव किए गए नंबर पर कॉल करके जाँचें।",
        ),
    ],
    ("caution", "kyc"): [
        LocalizedText(
            en="Do not tap unexpected links; check notifications directly inside the official service app.",
            hi="अनजान लिंक न खोलें; सीधे आधिकारिक ऐप या वेबसाइट पर जाकर सूचना जाँचें।",
        ),
    ],
    ("caution", "upi"): [
        LocalizedText(
            en="Do not approve unknown payment links or share screen access.",
            hi="अनजान पेमेंट लिंक स्वीकार न करें और स्क्रीन शेयर न करें।",
        ),
    ],
    ("caution", "lottery"): [
        LocalizedText(
            en="Treat unexpected prize or parcel links with caution and verify on the official site.",
            hi="अनजान इनाम या पार्सल लिंक पर भरोसा न करें; आधिकारिक वेबसाइट से जाँचें।",
        ),
    ],
    ("caution", "other"): [
        LocalizedText(
            en="Do not open unexpected links or keep the chat secret; verify through a known official source.",
            hi="अनजान लिंक न खोलें और बात गुप्त न रखें; आधिकारिक स्रोत से पुष्टि करें।",
        ),
    ],
}

DEFAULT_ACTIONS_BY_RISK: dict[RiskLevel, list[LocalizedText]] = {
    "high": ACTION_TEMPLATES[("high", "other")],
    "caution": ACTION_TEMPLATES[("caution", "other")],
    "few_signals": [
        LocalizedText(
            en="No obvious pressure request appeared, though sender identity is still unverified.",
            hi="कोई स्पष्ट दबाव या माँग नहीं दिखी, लेकिन भेजने वाले की पहचान अभी सत्यापित नहीं है।",
        ),
        LocalizedText(
            en="Still confirm details through a known official channel before acting.",
            hi="कोई भी कदम उठाने से पहले आधिकारिक स्रोत से जानकारी की पुष्टि जरूर करें।",
        ),
    ],
    "unclear": [
        LocalizedText(
            en="Upload a clearer screenshot crop or paste more non-sensitive context to review.",
            hi="बेहतर जाँच के लिए साफ़ स्क्रीनशॉट क्रॉप अपलोड करें या बिना निजी जानकारी वाला पूरा संदर्भ लिखें।",
        ),
        LocalizedText(
            en="Do not send money, OTPs, or PINs until you verify the sender independently.",
            hi="भेजने वाले की स्वतंत्र पुष्टि होने तक पैसे, OTP या PIN न दें।",
        ),
    ],
}


def get_reviewed_actions(risk: RiskLevel, category: ScamCategory) -> list[LocalizedText]:
    """Return 1-3 locally reviewed bilingual actions for the given risk and category."""
    if risk in ("few_signals", "unclear"):
        return list(DEFAULT_ACTIONS_BY_RISK[risk])
    return list(ACTION_TEMPLATES.get((risk, category), DEFAULT_ACTIONS_BY_RISK[risk]))

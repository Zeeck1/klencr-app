import { KLENCR_FACEBOOK_URL } from './appBranding';

export type LegalDocumentId = 'privacy' | 'terms';

export type LegalSection = {
  title: string;
  body: string;
};

export type LegalDocument = {
  id: LegalDocumentId;
  title: string;
  effectiveDate: string;
  lastUpdated: string;
  intro: string;
  sections: LegalSection[];
  footer: string;
};

const CONTACT_LINE = `Contact us on Facebook: ${KLENCR_FACEBOOK_URL}`;

export const LEGAL_DOCUMENTS: Record<LegalDocumentId, LegalDocument> = {
  privacy: {
    id: 'privacy',
    title: 'Privacy Policy',
    effectiveDate: 'July 19, 2026',
    lastUpdated: 'July 19, 2026',
    intro:
      'This Privacy Policy explains how klencr (“we,” “us,” or “our”) collects, uses, shares, and protects information when you use the klencr mobile application and related services (the “Service”). By creating an account or using klencr, you agree to this Privacy Policy.',
    sections: [
      {
        title: '1. Who we are',
        body:
          'klencr is a smart social feed where you can interact with people and AI. You can create text, photo, and video posts, receive AI responses, chat with people you have hooked, and optionally subscribe to klencr Pro.',
      },
      {
        title: '2. Information we collect',
        body:
          'Account & profile: email, display name, password (secured by our auth provider), avatar, background image, bio, tags, and privacy preferences.\n\n' +
          'Sign-in: email/password, Google Sign-In, and Apple Sign-In (where available).\n\n' +
          'Content you create: posts, images, videos, thumbnails, hashtags, visibility settings, AI answers, advice (comments), reactions, Collections, direct messages, and post reports.\n\n' +
          'Social & safety: Hook relationships, blocks, mutes, and notifications.\n\n' +
          'AI & usage: prompts, optional images/video frames for vision, optional web-search queries, model choices, usage metadata, and optional AI Studio feedback.\n\n' +
          'Device/technical: push tokens, platform info for notifications, messaging presence, and local settings on your device (theme, autoplay, AI preferences, on-device AI Studio history).\n\n' +
          'Payments: if you subscribe to klencr Pro, Stripe processes payment; we receive subscription status, not your full card number.\n\n' +
          'We do not request precise GPS location for core features, and we do not sell your personal information.',
      },
      {
        title: '3. How we use information',
        body:
          'We use information to operate accounts and the feed; provide messaging, Hooking, Collections, and notifications; generate AI responses and moderate media; enforce usage limits; process Pro subscriptions; improve reliability and prevent abuse; send important notices; and comply with law.',
      },
      {
        title: '4. AI processing',
        body:
          'Your prompts and related media may be processed by third-party AI providers through our AI gateway (including services associated with models such as ChatGPT/OpenAI, Claude/Anthropic, Gemini/Google, Grok/xAI, and other routed models). When web search is enabled, your query may be sent to a search provider. Do not submit sensitive personal data to AI features unless you understand third parties may process it. We also use automated checks to block prohibited media.',
      },
      {
        title: '5. How we share information',
        body:
          'We share data with service providers needed to run klencr: Supabase (auth, database, storage, realtime), AI providers/OpenRouter, Serper (when web search is on), Stripe (Pro payments), Apple/Google (sign-in), Google AdMob (when ads are enabled), Expo Push (notifications), and other users for content you choose to make visible.\n\n' +
          'We may disclose information if required by law, to protect safety/rights, or in a business transfer. We do not sell your personal information.',
      },
      {
        title: '6. Visibility of your content',
        body:
          'Public posts may appear in Explore and on your profile. Hooked-only posts are limited to people who hooked you (and you). Private posts are only for you. Messages are visible to conversation participants, subject to blocks and messaging settings. You can hide Hook lists or Collections in Settings.',
      },
      {
        title: '7. Retention',
        body:
          'We retain account and content data while your account is active and as needed to operate the Service, resolve disputes, and meet legal obligations. You may delete some content in-app. For full account deletion, contact us on Facebook. Local device data can be cleared by uninstalling the app or clearing app storage.',
      },
      {
        title: '8. Security',
        body:
          'We use appropriate security measures, including secure authentication and access controls. No system is perfectly secure—use a strong password and protect your device.',
      },
      {
        title: '9. Children’s privacy',
        body:
          'klencr is not directed to children under 13 (or the higher minimum age in your country). We do not knowingly collect personal information from children under that age. Sexual content involving minors is strictly prohibited. Contact us if you believe a child has provided personal information.',
      },
      {
        title: '10. Your choices',
        body:
          'You can edit your profile, adjust privacy/messaging settings, manage device permissions, and sign out. Depending on your region, you may have rights to access, correct, delete, or export personal data—contact us via Facebook to request assistance.',
      },
      {
        title: '11. Changes',
        body:
          'We may update this Privacy Policy and will revise the “Last updated” date. Continued use after changes means you accept the updated Policy where permitted by law.',
      },
      {
        title: '12. Contact',
        body: CONTACT_LINE,
      },
    ],
    footer:
      'This Policy describes klencr’s practices based on the current product. It is not legal advice.',
  },
  terms: {
    id: 'terms',
    title: 'Terms of Service',
    effectiveDate: 'July 19, 2026',
    lastUpdated: 'July 19, 2026',
    intro:
      'These Terms of Service (“Terms”) govern your use of the klencr mobile application and related services (the “Service”). By signing up, signing in, or using klencr, you agree to these Terms and our Privacy Policy.',
    sections: [
      {
        title: '1. The Service',
        body:
          'klencr lets you create text, photo, and video posts; get AI responses; Hook people; react and leave advice; message users you have hooked; use AI Studio; and optionally subscribe to klencr Pro. Features may change, suspend, or end at any time.',
      },
      {
        title: '2. Eligibility',
        body:
          'You must be at least 13 years old (or the higher minimum age required where you live). By using klencr, you confirm that you meet this requirement.',
      },
      {
        title: '3. Accounts',
        body:
          'Keep your credentials secure and provide accurate information. You are responsible for activity on your account. We may suspend or terminate accounts that violate these Terms or create risk for users or the Service.',
      },
      {
        title: '4. Acceptable use',
        body:
          'You agree not to post illegal, harmful, hateful, harassing, or fraudulent content; post sexual content involving minors (strictly prohibited); spam or scam; impersonate others; upload malware; harass users; violate intellectual property or privacy rights; bypass limits, safety systems, or payments; or misuse AI features to violate these rules or the law. We may remove content or ban accounts for violations.',
      },
      {
        title: '5. Your content',
        body:
          'You own content you create. By posting, you grant klencr a worldwide, non-exclusive, royalty-free license to host, store, display, reproduce, and distribute that content as needed to operate the Service according to your visibility settings. You must have the rights to post what you upload.',
      },
      {
        title: '6. AI features',
        body:
          'AI answers may be inaccurate or inappropriate. Do not rely on them for medical, legal, financial, or safety-critical decisions. Prompts and media may be processed by third-party AI providers. Free and Pro limits may apply and may change. Web search, when enabled, may use third-party search results. We do not guarantee continuous AI availability.',
      },
      {
        title: '7. Messaging and Hooking',
        body:
          '“Hook” means following another account. Messaging from a profile is available when you have hooked that user and messaging is otherwise allowed. Users may block messages, block/mute others, and report posts. Do not use messaging for spam, threats, or abuse.',
      },
      {
        title: '8. klencr Pro',
        body:
          'klencr Pro is an optional paid subscription with benefits shown in the app (such as higher AI limits, video benefits, Latest AI models, and Pro indicators). Payments are processed by Stripe. Unless required by law, fees are generally non-refundable. We may change pricing or benefits with notice where required. For subscription help, contact us on Facebook.',
      },
      {
        title: '9. Advertising',
        body:
          'The Service may show ads (including interstitial ads) when advertising features are enabled. Ad partners may collect device identifiers under their policies and your device settings.',
      },
      {
        title: '10. Intellectual property',
        body:
          'klencr branding and software belong to us or our licensors. Third-party model names and logos are trademarks of their owners and are used only to identify available AI options.',
      },
      {
        title: '11. Disclaimers',
        body:
          'THE SERVICE IS PROVIDED “AS IS” AND “AS AVAILABLE.” TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE DISCLAIM WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE OR AI OUTPUT WILL BE ACCURATE, SECURE, OR UNINTERRUPTED.',
      },
      {
        title: '12. Limitation of liability',
        body:
          'TO THE MAXIMUM EXTENT PERMITTED BY LAW, KLENCR WILL NOT BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR LOSS OF PROFITS, DATA, OR GOODWILL. OUR TOTAL LIABILITY FOR ANY CLAIM WILL NOT EXCEED THE GREATER OF (A) AMOUNTS YOU PAID US FOR KLENCR PRO IN THE PRIOR 12 MONTHS OR (B) USD $50, except where the law requires otherwise.',
      },
      {
        title: '13. Termination',
        body:
          'You may stop using klencr anytime and may request account closure via Facebook. We may suspend or terminate access for violations, legal reasons, or Service discontinuation. Surviving terms include ownership, disclaimers, limitations, and indemnity.',
      },
      {
        title: '14. Changes',
        body:
          'We may update these Terms and will revise the “Last updated” date. Continued use after changes become effective constitutes acceptance where permitted by law.',
      },
      {
        title: '15. Contact',
        body: CONTACT_LINE,
      },
    ],
    footer:
      'These Terms describe the current klencr product. They are not legal advice.',
  },
};

export function getLegalDocument(id: LegalDocumentId): LegalDocument {
  return LEGAL_DOCUMENTS[id];
}

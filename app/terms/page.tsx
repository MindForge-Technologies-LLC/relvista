import {
  Blocks,
  PublicPage,
  Section,
  type Block,
} from "@/components/public/public-page";
import { pageMetadata, SITE_NAME } from "@/lib/seo";
import {
  COMPANY,
  LEGAL_UPDATED,
  supportHref,
  supportLabel,
} from "@/lib/company";
import { TRIAL_DAYS } from "@/lib/db/billing";
import { FREE_EDITOR_LIMIT, PLAN_EDITOR_MINOR } from "@/lib/pricing";

/*
 * Terms of service.
 *
 * Drafted on 17 November 2026 with the legal-document-review agent against
 * the code, then filled in. Where the draft and the brief disagreed, the code
 * won, and two of those findings were fixed in code rather than disclosed:
 * subscribing during the trial now keeps the rest of it (trial_end in
 * app/actions/billing.ts), and Checkout collects VAT/tax IDs.
 *
 * Choices made for the open questions — change them here, and record the
 * change in docs/LEGAL_AND_PRIVACY.md §9:
 * - §8 is the data processing agreement until a separate signable DPA exists.
 * - Transfers rely on the Standard Contractual Clauses and UK Addendum, and on
 *   providers' Data Privacy Framework certifications where they hold them.
 * - Agencies may run their own pipeline for client work; no client access.
 * - Liability cap: 12 months' fees, with a US$100 floor so a trial customer's
 *   cap is not zero (which UK reasonableness tests would likely reject).
 * - We give an IP indemnity (§19.2) — market standard, low exposure.
 * - Venue: the defending party's home courts, which UK/EU buyers accept.
 *
 * Prices, the trial length and the editor count are read from the code, so
 * a pricing change cannot leave this page quoting the old one.
 */

export const metadata = pageMetadata({
  title: `Terms — ${SITE_NAME}`,
  description: `The terms for using ${SITE_NAME}: trial, subscription, your data, data processing, acceptable use and liability.`,
  path: "/terms",
});

const usd = (minor: number) => `US$${(minor / 100).toFixed(0)}`;

function terms(support: string): [string, Block[]][] {
  return [
    [
      "1. Acceptance and authority",
      [
        `1.1 Business use only. ${SITE_NAME} is for businesses and other organisations, not consumers. By creating a workspace you confirm you are using the Service for your trade, business or profession.`,
        "1.2 Authority. The person who creates a workspace, or accepts these terms for an organisation, confirms they have authority to bind it. If they do not, they accept these terms personally.",
        "1.3 Acceptance. You accept these terms when you create a workspace or first use the Service, whichever comes first. If you do not agree, do not use the Service.",
        "1.4 Order of documents. These terms incorporate our [Privacy Notice](/privacy) and the data processing terms in section 8. For personal data, section 8 (and any separately signed data processing agreement) takes priority; for everything else, these terms do.",
      ],
    ],
    [
      "2. Definitions",
      [
        [
          `"Service": the hosted ${SITE_NAME} sales CRM, including its website, application, API, webhooks, public lead forms and integrations.`,
          `"Workspace": the separate, isolated account your organisation uses in the Service.`,
          `"Owner": a user with the owner role in a Workspace. Owners manage billing, roles and closure.`,
          `"Editor": any user whose role lets them change records — today the owner, admin and member roles. "Viewer": a user with read-only access.`,
          `"Authorised Users": the people you invite to your Workspace.`,
          `"Customer Data": everything you or your Authorised Users put into the Service, or that it collects for you, including records about your contacts and submissions to your lead forms.`,
          `"Third-Party Service": a product we do not provide that you choose to connect, such as Google, Microsoft or Slack.`,
          `"Fees": the subscription charges in section 5.`,
        ],
      ],
    ],
    [
      "3. The Service and changes to it",
      [
        "3.1 What we provide. We provide the Service as it exists at the time, with reasonable skill and care, consistent with these terms.",
        "3.2 Changes. We may add, change or remove features. If we remove or materially reduce a feature a paid plan depends on, we will email Owners at least 30 days in advance. If the change materially harms you, you may cancel within those 30 days and we will refund Fees prepaid for the period after the change.",
        `3.3 Availability and support. We work to keep the Service available and to restore it quickly when it is not. We do not offer a service level agreement or guarantee uninterrupted service. Support is by email at ${support}; we aim to reply within one business day. That is an aim, not a contractual commitment.`,
        "3.4 Beta features. Features labelled beta or preview are optional and may change or be withdrawn without notice.",
      ],
    ],
    [
      "4. Accounts, roles and credentials",
      [
        "4.1 Your users. Owners decide who is invited and what role each person has. You are responsible for your Authorised Users' use of the Service and for removing access from anyone who should no longer have it.",
        `4.2 Credentials. Keep sign-in details secret; each person uses their own account. Tell us promptly at ${support} if you believe an account or key has been compromised.`,
        "4.3 API keys. Owners and admins can create API keys, limited to the scope chosen when created. Keys expire after 90 days and stop working when their creator leaves the Workspace or loses admin rights. Treat them like passwords. Activity carried out with your credentials or API keys is treated as yours, unless it results from our failure to secure the Service.",
        "4.4 Webhooks. You choose where webhook events are sent, and you are responsible for securing those endpoints and for what happens to data after it reaches them.",
      ],
    ],
    [
      "5. Trial, fees, billing and taxes",
      [
        `5.1 Free trial. Every new Workspace has a free ${TRIAL_DAYS}-day trial of the Premium plan, counted from when it is created. No card is needed to start. If you subscribe before the trial ends, billing starts when the trial would have ended; in the trial's last two days it starts on the day you subscribe. A Workspace that does not subscribe moves to the Free plan when the trial ends.`,
        `5.2 Plans and prices. The Free plan costs nothing and allows up to ${FREE_EDITOR_LIMIT} Editors. The Standard plan costs ${usd(PLAN_EDITOR_MINOR.standard)} and the Premium plan ${usd(PLAN_EDITOR_MINOR.premium)} per Editor per month. Viewers are free on every plan. What each plan includes is shown on the pricing page. Prices are in US dollars.`,
        "5.3 Taxes. Prices exclude taxes. Our payment processor calculates applicable sales tax, VAT or similar taxes at checkout from the billing details you give, including any tax ID you enter. You are responsible for accurate billing details and for any tax you must self-assess, such as under a reverse-charge rule.",
        "5.4 Billing. Subscriptions are billed monthly in advance through Stripe and renew automatically until cancelled. Stripe's terms apply to your payment details; we never receive your card number.",
        "5.5 Changes in the number of Editors or the plan. Your Editor count follows your Workspace automatically, and Owners can move between the Standard and Premium plans from the billing page. When an Editor is added or removed, or the plan changes, Stripe adjusts the charge for the rest of the billing month, usually as a prorated charge or credit on your next invoice. Credits apply to future invoices and are not paid out as cash, except as sections 3.2 or 16.5 provide.",
        "5.6 Failed payments. If a payment fails, the Workspace stays fully usable while Stripe retries it, and we tell the Owner. If payment still has not succeeded after the retry period, the subscription may end and the Workspace moves to the Free plan as in section 5.8.",
        "5.7 Cancellation. Owners can cancel at any time from the billing page. Cancellation takes effect at the end of the current paid month, with full access to the plan until then, after which the Workspace moves to the Free plan. We do not refund part-months, except as sections 3.2 or 16.5 provide.",
        `5.8 The Free plan and read-only state. If the trial ends without a subscription, or a subscription ends, the Workspace moves to the Free plan. Nothing is deleted. Features of the paid plans, including automated sending such as email sequences, stop until the Workspace subscribes again. If the Workspace then has more than ${FREE_EDITOR_LIMIT} Editors it becomes read-only — you can still read and export everything — until Editors are reduced to ${FREE_EDITOR_LIMIT} or it subscribes.`,
        "5.9 Price changes. We will email Owners at least 30 days before a new price applies to an existing subscription. It applies from your first billing date after the notice period; if you do not accept it, you can cancel before then.",
        "5.10 Promotions. Promotion codes apply only as stated when issued and have no cash value.",
      ],
    ],
    [
      "6. Your data",
      [
        "6.1 Ownership. Customer Data belongs to you. These terms give us no ownership of it.",
        "6.2 Our licence to use it. You give us a limited, non-exclusive, worldwide licence to host, copy, process, transmit and display Customer Data only as needed to provide, secure and support the Service for you, to prevent abuse, and to comply with law. We do not sell Customer Data, use it to train machine-learning models, or combine it with other customers' data.",
        "6.3 Your responsibilities. You are responsible for Customer Data and for having a lawful basis — including any notices and consents required — to collect it, store it in the Service and use it, including personal data about your contacts and people who submit your lead forms. Each published lead form must link to your own privacy notice.",
        "6.4 Export. Owners and admins can export the whole Workspace at any time from Settings → Data and privacy — during the trial, after it ends, while a payment is past due and after cancellation. The export is in a standard machine-readable format and excludes credentials, security tokens and private mailbox data.",
        "6.5 Service data. We may use technical information about how the Service runs, such as error rates and performance, to operate and improve it. We do not use the contents of Customer Data for this, and nothing we publish from it will identify you or any individual.",
      ],
    ],
    [
      "7. Privacy",
      [
        "Our [Privacy Notice](/privacy) explains how we handle account and billing data, for which we are the controller, and lists the subprocessors who help us run the Service.",
      ],
    ],
    [
      "8. Data processing",
      [
        "8.1 Roles. For personal data in Customer Data, you are the controller and we are your processor (or service provider). We process it only on your documented instructions; these terms and your use and configuration of the Service are those instructions.",
        "8.2 Our commitments. For that personal data, we will:",
        [
          "process it only to provide the Service, unless law requires otherwise — in which case we will tell you unless the law forbids it;",
          "make sure people authorised to process it are bound by confidentiality;",
          "keep appropriate technical and organisational security measures in place, as described on our [Security](/security) page;",
          "use only the subprocessors listed in the Privacy Notice, and give Owners at least 30 days' email notice before adding or replacing one. If you object on reasonable grounds we cannot address, you may cancel and receive a refund of Fees prepaid for the period after the change;",
          "help you, as far as is reasonable, respond to requests from individuals exercising their data rights and meet your obligations on security, breach notification and impact assessments;",
          "notify you without undue delay after becoming aware of a personal data breach affecting your Customer Data;",
          "delete Customer Data at the end of the Service as section 16 describes, unless law requires us to keep it; and",
          "make available the information reasonably needed to show we comply with this section, and allow audits by you or an auditor you mandate on reasonable notice, at most once a year unless a regulator requires more, at your cost and subject to confidentiality.",
        ],
        "8.3 International transfers. Workspace data is hosted in the EU (Frankfurt). Some subprocessors, and we ourselves as a US company, access data from the United States. Where the law requires a transfer mechanism for personal data leaving the EEA, UK or Switzerland, we rely on the European Commission's Standard Contractual Clauses (incorporated into these terms by reference) with the UK International Data Transfer Addendum, and on our providers' safeguards, including the EU-US Data Privacy Framework where a provider is certified.",
        `8.4 Data processing agreement. This section 8 is our data processing agreement. If your organisation needs a separately signed agreement, ask us at ${support}.`,
      ],
    ],
    [
      "9. Acceptable use",
      [
        "9.1 Email and sequences. This covers all email sent through the Service, whether from a mailbox a user connects or through our email delivery provider. You must:",
        [
          "send only to people you have a lawful basis to email, and record the consent the Service asks for before enrolling a contact in a sequence;",
          "comply with the anti-spam and electronic marketing laws that apply to you and your recipients, including CAN-SPAM in the US, PECR in the UK and the ePrivacy rules of EU member states;",
          "identify yourself accurately as the sender, without misleading subject lines or headers;",
          "honour unsubscribe requests — the Service adds an unsubscribe link to sequence emails and suppresses addresses that use it; do not remove it, work around it, or re-add people who opted out; and",
          "not send to purchased or scraped lists, or send bulk unsolicited mail.",
        ],
        "9.2 You must not, and must not let anyone else:",
        [
          "try to access another customer's Workspace or data, or any part of the Service you are not authorised to use;",
          "probe, scan or test the Service for vulnerabilities without our written permission — report suspected issues to us instead; we welcome good-faith reports that do not touch other customers' data;",
          "interfere with or overload the Service, get around rate limits or security controls, or introduce malware;",
          "use the Service for anything unlawful, fraudulent or harmful, or to store or send content you have no right to, or that infringes others' rights, is defamatory or abusive;",
          "store payment card data, government identification numbers, health data or other special-category data in the Service;",
          "resell, sublicense or rent the Service, or provide Workspaces to third parties. Agencies may use the Service for their own sales pipeline, including work for clients, but not to give clients their own access;",
          "copy, reverse-engineer or decompile the Service, except as the law expressly allows; or",
          "use the Service to build a competing product.",
        ],
        "9.3 Lead forms. Public lead forms must collect information lawfully, link to your privacy notice, and must not be used for phishing or to collect credentials.",
      ],
    ],
    [
      "10. Third-party services",
      [
        "10.1 Your choice. Connecting a Third-Party Service is optional. Each person who connects their own Google or Microsoft account authorises that connection and can disconnect it at any time.",
        "10.2 Their terms. Your use of a Third-Party Service is governed by your agreement with its provider. We are not responsible for Third-Party Services or for changes on their side that stop an integration working, though we will make reasonable efforts to restore one.",
        "10.3 Data flow. When you connect a Third-Party Service, you instruct us to exchange data with it as the integration describes. Our use of information from Google and Microsoft accounts is limited to providing the features you enabled, as described in the Privacy Notice.",
      ],
    ],
    [
      "11. Feedback",
      [
        "If you send us suggestions, we may use them without restriction or payment. That gives us no right to your Customer Data or Confidential Information, and we will not name you as the source without permission.",
      ],
    ],
    [
      "12. Confidentiality",
      [
        `12.1 "Confidential Information" is non-public information one party shares with the other that is marked confidential or that a reasonable person would treat as confidential. Customer Data is your Confidential Information; non-public details of the Service, including its security, are ours.`,
        "12.2 Each party will use the other's Confidential Information only for these terms, share it only with employees, contractors, subprocessors and advisers who need it and are bound by similar duties, and protect it with at least reasonable care.",
        "12.3 These duties do not cover information that is or becomes public through no fault of the receiving party, that it already lawfully knew, that it receives lawfully from someone else without restriction, or that it develops independently. A party may disclose Confidential Information where law or a court requires it and, where allowed, will give the other party notice first.",
        "12.4 These duties last during these terms and for three years after, and for as long as information remains a trade secret or personal data.",
      ],
    ],
    [
      "13. Intellectual property",
      [
        "13.1 Ours. We and our licensors own the Service, its software, design, documentation and trade marks. Apart from the right to use the Service under these terms, nothing transfers to you.",
        "13.2 Your right to use the Service. On any plan, your Authorised Users may use the features of that plan for your internal business purposes under these terms. While a Workspace is read-only, that right covers reading and exporting.",
        "13.3 Yours. You keep all rights in Customer Data and in your own content, names and trade marks.",
      ],
    ],
    [
      "14. Suspension",
      [
        "14.1 We may suspend all or part of a Workspace — such as sending, API access or a lead form — if we reasonably believe it breaches section 9, creates a security risk to the Service or other customers, exposes us to legal liability, or if the law requires it.",
        "14.2 We will limit a suspension to what is reasonably necessary, tell the Owner why (in advance where practical, otherwise promptly afterwards) unless the law forbids it, give you a reasonable chance to fix a fixable issue, and lift the suspension once it is resolved.",
        "14.3 Unless the law forbids it or the suspension is for an active security threat, you can still export Customer Data while suspended.",
      ],
    ],
    [
      "15. Warranties and disclaimers",
      [
        `15.1 Apart from what these terms expressly promise, and to the extent the law allows, the Service is provided "as is" and "as available". We disclaim all other warranties, express or implied, including merchantability, fitness for a particular purpose, non-infringement, and that the Service will be uninterrupted or error-free. We do not warrant that using the Service will make your email compliant or deliverable, or produce any particular sales result.`,
        "15.2 Each party warrants that it has the authority to enter into these terms.",
      ],
    ],
    [
      "16. Term, termination and your data",
      [
        "16.1 Term. These terms apply from when you accept them until the Workspace is closed and its data erased, or until they end under this section.",
        "16.2 By you. You can stop using the Service at any time. To end a subscription, cancel it as in section 5.7. To have the Workspace erased, an Owner can request closure in Settings → Data and privacy.",
        "16.3 By us, for convenience. We may end these terms for a Workspace by giving the Owner at least 30 days' notice by email.",
        "16.4 By us, for breach. We may end these terms by notice to the Owner if you materially breach them and do not fix the breach within 14 days of our telling you. If the breach cannot be fixed, or involves serious or repeated abuse under section 9, we may end them immediately.",
        "16.5 Refunds. If we end these terms under section 16.3, or you end them because we materially breached them and did not fix it within 30 days of your notice, we will refund Fees prepaid for any period after termination.",
        "16.6 Export window. When these terms end for any reason other than a legal requirement or an active security threat, you will have at least 30 days to export Customer Data in read-only mode.",
        "16.7 Erasure. After the export window, and once any subscription has ended, we erase the Workspace's Customer Data within 30 days, as the Privacy Notice describes. Copies in backups expire on their normal cycle unless law requires us to keep something. Stripe keeps billing records under its own legal obligations.",
        "16.8 What continues. Sections 6.1, 8 (while we hold Customer Data), 11, 12, 13.1, 15, 17, 18 and 20 to 24 continue after these terms end, as do Fees properly due.",
      ],
    ],
    [
      "17. Limitation of liability",
      [
        "17.1 Excluded losses. To the extent the law allows, neither party is liable to the other for indirect, incidental, special, consequential or punitive damages, or for loss of profits, revenue, business, goodwill or anticipated savings, however caused, even if told such loss was possible.",
        "17.2 Cap. To the extent the law allows, each party's total liability for all claims arising out of or relating to these terms or the Service is limited to the greater of the Fees you paid us in the 12 months before the event giving rise to the claim, and US$100.",
        "17.3 Exceptions. Sections 17.1 and 17.2 do not limit your obligation to pay Fees properly due, either party's obligations under section 19, liability for fraud, fraudulent misrepresentation or wilful misconduct, or any liability that cannot be limited or excluded by law, including for death or personal injury caused by negligence.",
        "17.4 Data. We take the backup measures described on our Security page. Keep your own export of any Customer Data you cannot afford to lose.",
      ],
    ],
    [
      "18. Responsibility for your users and our providers",
      [
        "18.1 You are responsible for what your Authorised Users do in the Service as if you had done it yourself.",
        "18.2 We are responsible for the subprocessors we use to provide the Service as if their actions were our own, subject to section 17.",
      ],
    ],
    [
      "19. Indemnities",
      [
        "19.1 By you. You will defend us against any third-party claim, and pay resulting damages, fines, settlements and reasonable legal costs, to the extent it arises from Customer Data or other content you provide (including claims that you lacked a lawful basis or consent to collect, store or email it), from your or your Authorised Users' breach of section 9, or from your use of a Third-Party Service in breach of its terms.",
        "19.2 By us. We will defend you against any third-party claim alleging that your use of the Service, as we provide it and in line with these terms, infringes that third party's intellectual property rights, and pay resulting damages, settlements and reasonable legal costs awarded against you or agreed by us. If such a claim is made or likely, we may get you the right to keep using the Service, change it so it no longer infringes without materially reducing its functions, or — if neither is reasonably possible — end your subscription and refund prepaid Fees for the remaining period. This does not cover claims arising from Customer Data, Third-Party Services, your changes, or combination with things we did not provide, and it is your only remedy for such claims.",
        "19.3 Process. The party seeking protection must tell the other promptly (a delay matters only to the extent it causes prejudice), let the other control the defence and settlement — provided no settlement admits fault for, or imposes an obligation on, the protected party without its consent — and give reasonable help at the other's expense.",
      ],
    ],
    [
      "20. Governing law and disputes",
      [
        `20.1 Law. These terms, and any dispute arising from them, are governed by the laws of ${COMPANY.jurisdiction}, without regard to conflict-of-law rules. The UN Convention on Contracts for the International Sale of Goods does not apply.`,
        "20.2 Talk first. Before starting proceedings, a party will write to the other describing the dispute, and both will try in good faith to resolve it for 30 days. Either party may still seek urgent injunctive relief at any time.",
        "20.3 Venue. Proceedings must be brought in the courts where the defending party has its principal place of business, and both parties consent to that jurisdiction.",
        "20.4 Mandatory law. Nothing in this section removes a protection the law of your country gives you that cannot be excluded by contract.",
      ],
    ],
    [
      "21. Notices",
      [
        "21.1 To you. We send notices to the email address of the Workspace's Owners and may also show them in the Service. Keep Owner email addresses current. A notice is received when sent, unless we receive a delivery failure.",
        `21.2 To us. Send notices to ${support}, with "Legal notice" in the subject. A notice is received when it reaches us, and we will acknowledge it.`,
      ],
    ],
    [
      "22. Assignment",
      [
        "Neither party may transfer these terms without the other's written consent, which will not be unreasonably withheld. Either party may transfer them without consent to a successor in a merger, acquisition or sale of all or substantially all of the relevant business, by notice, if the successor takes on these terms in full. If we transfer them this way, you may cancel without penalty within 30 days of our notice.",
      ],
    ],
    [
      "23. Force majeure",
      [
        "Neither party is liable for delay or failure caused by events beyond its reasonable control, such as natural disasters, war, civil unrest, government action, failures of public utilities or networks, or hosting-provider outages it could not reasonably avoid. The affected party will tell the other promptly and resume as soon as reasonably possible. This does not excuse Fees already due. If such an event prevents us from providing the Service for more than 30 consecutive days, either party may end these terms and we will refund prepaid Fees for the remaining period.",
      ],
    ],
    [
      "24. General",
      [
        "24.1 Entire agreement. These terms, with the documents section 1.4 incorporates, are the whole agreement between us about the Service and replace earlier discussions. Terms on your purchase orders do not apply.",
        "24.2 Severability. If any part is found unenforceable, it is enforced to the maximum extent allowed and the rest continues to apply.",
        "24.3 No waiver. Not enforcing a right straight away does not waive it.",
        "24.4 Independent parties. These terms create no partnership, agency or employment relationship.",
        "24.5 No third-party rights. Only you and we have rights under these terms, including for the purposes of the UK Contracts (Rights of Third Parties) Act 1999.",
        "24.6 Changes to these terms. We may update these terms and will change the date at the top. For a change that materially reduces your rights or increases your obligations, we will email Owners at least 30 days before it takes effect; if you do not accept it, you may cancel before then and we will refund Fees prepaid for the period after it. Other changes, such as clarifications or terms for new features, take effect when published. A change required by law may take effect sooner if the law requires.",
        "24.7 Language. These terms are written in English, which controls if a translation differs.",
      ],
    ],
  ];
}

export default function TermsPage() {
  const support = `[${supportLabel()}](${supportHref()})`;
  return (
    <PublicPage
      title="Terms of service"
      intro={`These terms are an agreement between ${COMPANY.legalName}, a limited liability company organised under the laws of ${COMPANY.jurisdiction} ("we", "us"), and the organisation that creates or uses a ${SITE_NAME} workspace ("you"). They are written in plain English on purpose; if anything is unclear, ask us before you rely on it.`}
      updated={LEGAL_UPDATED}
    >
      {terms(support).map(([title, blocks]) => (
        <Section key={title} title={title}>
          <Blocks blocks={blocks} />
        </Section>
      ))}
    </PublicPage>
  );
}

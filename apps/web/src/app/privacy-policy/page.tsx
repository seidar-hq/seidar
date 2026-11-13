import type { Metadata } from "next";
import LegalPage, { type LegalSection } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy | Seidar",
  description: "What Seidar collects, why, who it is shared with, and the choices you have.",
};

const UPDATED = "November 13, 2026";
const CONTACT = "hello@seidar.xyz";
const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

const sections: LegalSection[] = [
  {
    id: "scope",
    title: "Who we are and what this covers",
    body: (
      <>
        <p>
          Seidar is a non-custodial DeFi workspace for the Stellar network. This policy covers the Seidar website (seidar.xyz), the Seidar app (app.seidar.xyz), the
          documentation (docs.seidar.xyz), the public statistics page (analytics.seidar.xyz) and the Seidar API that powers them (together, the &ldquo;Services&rdquo;).
          &ldquo;Seidar&rdquo;, &ldquo;we&rdquo; and &ldquo;us&rdquo; mean the team that builds and operates the Services.
        </p>
        <p>
          It does not cover the wallets you connect, the blockchain itself, or the third-party protocols and services you reach through Seidar. They have their own policies,
          and we encourage you to read them.
        </p>
      </>
    ),
  },
  {
    id: "collect",
    title: "What we collect",
    body: (
      <>
        <p>
          <strong>Wallet addresses.</strong> When you connect a wallet or add one to watch, its public Stellar address is sent to our API so we can read its balances, positions,
          history and prices from the network and from data providers. An address is public information on the blockchain, but combined with your use of Seidar it can say
          something about you, so we treat it as personal data.
        </p>
        <p>
          <strong>Transactions you send through Seidar.</strong> We build and simulate transactions for your wallet to sign. When a signed transaction is submitted through our
          API we see it, as anyone on the network can once it is on the ledger.
        </p>
        <p>
          <strong>Sign-in.</strong> Some features save data for your wallet (your profile, your watchlist). To prove the wallet is yours, your wallet signs a plain message
          (it is not a transaction and costs nothing). We keep a one-time challenge for up to 10 minutes and a session for 7 days; only a cryptographic hash of the session token is
          stored.
        </p>
        <p>
          <strong>Profile (optional).</strong> If you set a username or a picture, we store them with your wallet address. They are public: anyone using Seidar can see them next to
          that address.
        </p>
        <p>
          <strong>Watchlist (optional).</strong> If you are signed in, your starred tokens and your token groups are stored with your wallet address so they follow you between
          devices. They are private to your wallet.
        </p>
        <p>
          <strong>Notifications.</strong> Messages Seidar shows you about your wallets (for example after a transaction) are stored with the wallet address they concern, with
          whether you have read them.
        </p>
        <p>
          <strong>Feedback.</strong> If you send feedback, we receive what you write, any images you attach (up to four), and a reply address if you give one. It is emailed to our
          team; the text and file names are also kept in our database.
        </p>
        <p>
          <strong>Usage statistics.</strong> To publish aggregate figures (active wallets, transactions and volume through Seidar), we record, once a day per connected wallet, a
          one-way hash of the address and the day, and for each transaction submitted through Seidar its on-chain hash, a hash of the sending address, the kind of action, the
          protocol and its US dollar value. We do not use third-party analytics, advertising pixels or tracking cookies.
        </p>
        <p>
          <strong>Technical data.</strong> Like any website, our hosting provider (Cloudflare) and our API receive your IP address, browser user agent and request details. We use
          them to deliver the Services, to limit abuse (requests are rate-limited per IP address) and to investigate errors. Request logs are kept for a short period.
        </p>
        <p>
          <strong>Information on your device.</strong> The app stores your portfolios, linked wallets, settings, starred tokens and cached data in your browser&apos;s local
          storage, and a service worker keeps copies of pages so the app can open when the network is poor. This stays on your device; clearing site data removes it.
        </p>
        <p>
          <strong>What we never collect.</strong> We never ask for or receive your secret key or recovery phrase, and we cannot move your funds. We do not need your name, email
          address or phone number to use Seidar.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <>
        <ul>
          <li>To provide the Services: show your holdings and positions, build and simulate transactions, keep your profile and watchlist, and show notifications.</li>
          <li>To keep the Services secure and working: prevent abuse and fraud, rate-limit requests, debug errors and measure performance.</li>
          <li>To understand use in aggregate and publish public statistics, without identifying individual wallets.</li>
          <li>To answer your feedback and messages.</li>
          <li>To meet legal obligations and enforce our Terms of Use.</li>
        </ul>
        <p>
          We do not sell your personal data, we do not use it for advertising, and we do not build profiles of you to sell to anyone. Where data protection law requires a legal basis,
          we rely on performing our agreement with you (providing the features you use), our legitimate interests (security, reliability, aggregate statistics), your consent for
          optional features (profile, synced watchlist, feedback) and legal obligations.
        </p>
      </>
    ),
  },
  {
    id: "share",
    title: "Who we share it with",
    body: (
      <>
        <p>We share data only as needed to run the Services:</p>
        <ul>
          <li>
            <strong>Hosting and infrastructure.</strong> Cloudflare hosts the site, app and API, stores our database and cache, and routes email.
          </li>
          <li>
            <strong>Blockchain infrastructure and data providers.</strong> To read the network and price assets, our servers query Stellar RPC and Horizon services, Stellar Expert,
            Stellar Index, CoinGecko, DefiLlama, Merkl and similar providers. These queries contain public wallet addresses or asset identifiers. Your browser also talks to Horizon
            (operated by the Stellar Development Foundation) directly to confirm transactions.
          </li>
          <li>
            <strong>Protocols and routing services.</strong> When you ask for a quote or build a transaction, the request, including your wallet address, may go to the service
            involved: for example Soroswap, XOXNO, Blend, DeFindex, Upshift, Sentora, Aquarius, Phoenix, Sushi, Zenex, Allbridge and NEAR Intents.
          </li>
          <li>
            <strong>Wallets.</strong> The wallet you connect (and WalletConnect, if you use it to connect a phone wallet) handles your connection and signatures under its own policy.
          </li>
          <li>
            <strong>AI services.</strong> Short summaries of public news about a token may be written by an AI model (Anthropic). Only public news headlines are sent, not your data.
            If we enable the Seidar assistant, the messages you send it and the wallet addresses you ask about are sent to Anthropic to produce answers.
          </li>
          <li>
            <strong>Legal reasons.</strong> If we are required by law, or need to protect the rights, safety or property of our users or others, we may disclose information to the
            relevant authorities.
          </li>
          <li>
            <strong>Changes to Seidar.</strong> If Seidar is reorganised, merged or sold, data may pass to the successor, which will remain bound by this policy until it changes it
            with notice.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "blockchain",
    title: "The blockchain is public",
    body: (
      <p>
        Transactions you sign are recorded on the Stellar network, which is public and permanent. Anyone can see them, and neither we nor anyone else can change or delete them.
        Deleting your data from Seidar does not remove anything from the blockchain.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <ul>
        <li>Sign-in challenges: up to 10 minutes. Sessions: 7 days, then deleted.</li>
        <li>Profile and watchlist: until you remove them or ask us to delete them.</li>
        <li>Notifications: kept with the wallet they concern until you ask us to delete them.</li>
        <li>Feedback: as long as needed to handle it and improve Seidar.</li>
        <li>Usage statistics: kept in hashed and aggregate form, which does not identify you.</li>
        <li>Request logs: a short period set by our hosting provider, for security and debugging.</li>
        <li>Cached public data (balances, prices, positions): minutes to days, refreshed from the network.</li>
      </ul>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <p>
          You can use Seidar without a profile and without signing in. You can edit or remove your username and picture in the app, unstar tokens and delete groups, and clear the
          data kept in your browser at any time.
        </p>
        <p>
          Depending on where you live (for example in the EU, the UK, or California), you may have the right to access the personal data we hold about you, correct it, delete it,
          restrict or object to how we use it, receive it in a portable format, and withdraw consent. We do not sell or share personal data for cross-context behavioural advertising.
          To exercise these rights, email {mail} from any address and tell us the wallet address concerned. Because we have no accounts, we may ask you to prove you control the wallet,
          for example by signing a message. You may also complain to your local data protection authority.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Data is encrypted in transit (HTTPS). Session tokens are stored only as hashes. Access to our systems is limited to the people who need it. No system is perfectly secure, so we
        cannot guarantee that data will never be exposed. Your wallet&apos;s keys never reach us, so a breach of Seidar cannot by itself move your funds; keep your secret key and recovery
        phrase private and never share them with anyone, including people claiming to be from Seidar.
      </p>
    ),
  },
  {
    id: "transfers",
    title: "International transfers",
    body: (
      <p>
        Our providers run infrastructure in many countries, so your data may be processed outside the country where you live. Where the law requires it, these transfers rely on
        appropriate safeguards such as standard contractual clauses.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: <p>Seidar is not intended for anyone under 18, and we do not knowingly collect data from children. If you believe a child has used Seidar, contact us and we will delete their data.</p>,
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We will update this policy when the Services or the law change. The date at the top shows the latest version. If a change materially affects how we use your data, we will
        point it out in the app before it takes effect.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: <p>Questions or requests about privacy: {mail}.</p>,
  },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={UPDATED}
      summary={
        <ul>
          <li>Seidar is non-custodial: we never receive your secret key or recovery phrase, and we cannot move your funds.</li>
          <li>You don&apos;t need an account, an email address or your name to use Seidar. We work with public wallet addresses.</li>
          <li>Profiles and synced watchlists are optional. Profiles are public; watchlists are private to your wallet.</li>
          <li>No advertising, no tracking cookies, no third-party analytics. We never sell your data.</li>
          <li>Transactions you sign are public on the Stellar network and can&apos;t be deleted by anyone.</li>
        </ul>
      }
      sections={sections}
    />
  );
}

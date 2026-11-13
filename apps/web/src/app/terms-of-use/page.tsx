import type { Metadata } from "next";
import LegalPage, { type LegalSection } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Use | Seidar",
  description: "The terms for using Seidar, a non-custodial interface to DeFi on Stellar.",
};

const UPDATED = "November 13, 2026";
const CONTACT = "hello@seidar.xyz";
const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

const sections: LegalSection[] = [
  {
    id: "agreement",
    title: "Agreement",
    body: (
      <>
        <p>
          These Terms of Use (&ldquo;Terms&rdquo;) govern your use of the Seidar website (seidar.xyz), app (app.seidar.xyz), documentation, statistics page and API (together, the
          &ldquo;Services&rdquo;), provided by the team that operates Seidar (&ldquo;Seidar&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). By using the Services you agree to these
          Terms and to our <a href="/privacy-policy">Privacy Policy</a>. If you do not agree, do not use the Services.
        </p>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "Who can use Seidar",
    body: (
      <>
        <p>You may use the Services only if:</p>
        <ul>
          <li>you are at least 18 years old and able to enter into a binding agreement;</li>
          <li>you are not a person or entity on a sanctions list (including those maintained by the United Nations, the United States, the European Union or the United Kingdom), and
            are not located in, or ordinarily resident in, a country or region subject to comprehensive sanctions;</li>
          <li>using the Services, and the protocols you reach through them, is lawful where you are. You are responsible for knowing and following your local laws.</li>
        </ul>
        <p>If you use the Services for an organisation, you confirm you are authorised to accept these Terms on its behalf.</p>
      </>
    ),
  },
  {
    id: "what",
    title: "What Seidar is, and is not",
    body: (
      <>
        <p>
          Seidar is a software interface. It reads public data from the Stellar network and from third-party services, shows it to you, and prepares transactions for you to review
          and sign in your own wallet. It lets you see and use protocols built by others, including swaps, lending and borrowing, liquidity pools, vaults, perpetual futures and a
          bridge into Stellar.
        </p>
        <p>
          <strong>Seidar is non-custodial.</strong> We never hold your funds, your secret key or your recovery phrase. Every transaction is signed by you, in your wallet, and only you
          can authorise it. We cannot reverse, cancel or recover a transaction once it is submitted to the network.
        </p>
        <p>
          Seidar is not a bank, broker, exchange, custodian, investment adviser or fiduciary. We do not operate the protocols you reach through Seidar, we do not execute trades on
          your behalf, and we do not control the Stellar network.
        </p>
      </>
    ),
  },
  {
    id: "wallet",
    title: "Your wallet and your responsibility",
    body: (
      <ul>
        <li>You are solely responsible for your wallet, its keys and its security. Anyone with your keys can move your funds; we cannot help you recover lost keys or stolen funds.</li>
        <li>
          Before signing, check what a transaction does. Seidar shows a summary and a simulation where it can, but your wallet is the final check, and what you sign is what happens.
        </li>
        <li>Watching an address in Seidar only reads public data. It does not give you or us any control over that address.</li>
        <li>You are responsible for any taxes that apply to your transactions and for keeping your own records.</li>
      </ul>
    ),
  },
  {
    id: "third-party",
    title: "Third-party protocols and services",
    body: (
      <>
        <p>
          The protocols and services you reach through Seidar, such as Soroswap, Aquarius, Phoenix, Sushi, the Stellar DEX, Blend, XOXNO, DeFindex, Upshift, Sentora, Zenex, Allbridge
          and NEAR Intents, are operated by others. They have their own terms, fees and risks. We do not control them, cannot guarantee how they behave, and are not responsible for
          their operation, their smart contracts, their losses, their decisions (for example to freeze a pool or change a rate), or the assets they issue.
        </p>
        <p>
          A protocol appearing in Seidar is not an endorsement or a recommendation. Assets, including stablecoins and tokenised real-world assets, are issued by third parties and
          carry the issuer&apos;s risks.
        </p>
      </>
    ),
  },
  {
    id: "seidar-contracts",
    title: "Seidar's own smart contracts",
    body: (
      <p>
        Some features use smart contracts written by Seidar, for example the contract that opens and closes leveraged Blend positions in a single transaction. These contracts have
        been tested and reviewed internally, but have not yet been audited by an independent security firm. Smart contracts can contain bugs that lead to loss of funds. Use these
        features only with amounts you can afford to lose, and only once you understand them.
      </p>
    ),
  },
  {
    id: "fees",
    title: "Fees",
    body: (
      <>
        <p>
          Seidar currently charges no fee of its own for swaps, lending, liquidity, vaults, perpetuals or bridging. You pay the Stellar network&apos;s transaction fees, and the
          fees of the protocols and routes you use, which are included in the quotes and summaries Seidar shows. Some partners share part of their own fees with Seidar as a referral
          reward; this does not add to what you pay.
        </p>
        <p>If we introduce a fee, it will be shown clearly before you sign anything that charges it, and these Terms will be updated.</p>
      </>
    ),
  },
  {
    id: "info",
    title: "Information is not advice",
    body: (
      <>
        <p>
          Everything in the Services, including prices, balances, APYs, health factors, liquidation prices, estimates of what a transaction will do, news, summaries written by AI,
          statistics and documentation, is provided for information only. It may be delayed, incomplete or wrong, because it comes from third-party sources and from estimates. It is not
          financial, investment, legal or tax advice, and it is not an offer or a recommendation to buy, sell or hold anything.
        </p>
        <p>Do your own research and, if you need advice, consult a qualified professional. You make your own decisions and bear their outcome.</p>
      </>
    ),
  },
  {
    id: "risks",
    title: "Risks you accept",
    body: (
      <>
        <p>Using DeFi involves serious risk, including the risk of losing everything you put in. These risks include, among others:</p>
        <ul>
          <li><strong>Market risk:</strong> crypto assets are volatile and can lose most or all of their value quickly.</li>
          <li><strong>Leverage and liquidation:</strong> borrowing, leveraged positions and perpetual futures can be liquidated, losing your collateral, sometimes faster than you can react.</li>
          <li><strong>Smart contract risk:</strong> contracts, including audited ones, can have bugs or be exploited.</li>
          <li><strong>Oracle and pricing risk:</strong> price feeds can be wrong or delayed, and pools can trade away from fair prices.</li>
          <li><strong>Liquidity risk:</strong> you may be unable to withdraw when a pool is fully borrowed, frozen or wound down, or when a vault has a withdrawal queue.</li>
          <li><strong>Stablecoin and issuer risk:</strong> stablecoins and tokenised assets can lose their peg or be frozen by their issuer.</li>
          <li><strong>Bridge risk:</strong> moving funds between networks relies on third parties and can be delayed or fail; deposits sent to a wrong address or without a required memo can be lost.</li>
          <li><strong>Network risk:</strong> the Stellar network or the services Seidar depends on can be congested, unavailable or changed.</li>
          <li><strong>Regulatory risk:</strong> laws can change and may affect your ability to use certain protocols or assets.</li>
        </ul>
      </>
    ),
  },
  {
    id: "conduct",
    title: "Acceptable use",
    body: (
      <>
        <p>You agree not to:</p>
        <ul>
          <li>use the Services for anything unlawful, including money laundering, terrorist financing, fraud or sanctions evasion;</li>
          <li>attack, overload, scrape at scale, or try to break the security of the Services or of anyone using them;</li>
          <li>interfere with other users, or use the Services to manipulate markets;</li>
          <li>choose a username or picture that impersonates someone, misleads others, infringes anyone&apos;s rights, or is offensive or unlawful;</li>
          <li>misrepresent your connection with Seidar, or copy the Services to deceive people (for example in phishing sites).</li>
        </ul>
        <p>We may remove or change a username or picture that breaks these rules, and limit access for anyone who abuses the Services.</p>
      </>
    ),
  },
  {
    id: "ip",
    title: "Intellectual property",
    body: (
      <p>
        The Services, including their design, text, graphics and software, belong to Seidar or its licensors. You may use them for your own use as these Terms allow. The Seidar name
        and logo may not be used without our permission. Third-party names and logos belong to their owners and appear only to identify their services. You keep the rights to anything
        you submit (such as feedback or a profile picture) and allow us to use it to run and improve the Services.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes to the Services",
    body: (
      <p>
        We work to keep the Services available, but they may be interrupted, slow or unavailable at times, and some features may be labelled as early or experimental. We may change,
        add or remove features, supported protocols or assets at any time. Your funds stay in your wallet and in the protocols you used, so you can always reach them directly through
        those protocols if Seidar is unavailable.
      </p>
    ),
  },
  {
    id: "disclaimers",
    title: "Disclaimers",
    body: (
      <p>
        To the fullest extent the law allows, the Services are provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind, express or implied,
        including warranties of merchantability, fitness for a particular purpose, accuracy, availability and non-infringement. We do not warrant that the Services, any data they show
        or any transaction they prepare will be accurate, complete, secure or error-free.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: (
      <>
        <p>
          To the fullest extent the law allows, Seidar and its team, contributors and partners will not be liable for any indirect, incidental, special, consequential or punitive damages,
          or for any loss of profits, revenue, data, digital assets or goodwill, arising from or related to your use of, or inability to use, the Services, any third-party protocol or
          asset, any transaction you sign, or any error in information shown, even if we were told such loss was possible.
        </p>
        <p>
          Our total liability for any claim related to the Services is limited to the greater of the fees you paid Seidar itself in the twelve months before the claim, or one hundred US
          dollars (US$100). Some jurisdictions do not allow certain limitations; in those places they apply only to the extent the law permits, and nothing in these Terms limits liability
          that cannot be limited by law.
        </p>
      </>
    ),
  },
  {
    id: "indemnity",
    title: "Indemnity",
    body: (
      <p>
        To the extent the law allows, you agree to cover Seidar and its team against claims, losses and costs (including reasonable legal fees) arising from your breach of these Terms,
        your misuse of the Services, or your violation of any law or anyone else&apos;s rights.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Suspension and termination",
    body: (
      <p>
        You can stop using the Services at any time. We may suspend or end access to the Services, or to features like profiles, if you break these Terms, if the law requires it, or to
        protect users or the Services. Ending access does not affect funds in your wallet. Sections that by their nature should survive (such as risks, disclaimers, limitation of
        liability and indemnity) survive termination.
      </p>
    ),
  },
  {
    id: "disputes",
    title: "Disputes",
    body: (
      <p>
        If you have a concern, contact us first at {mail}; most issues can be resolved quickly that way. If we cannot resolve a dispute informally within 30 days, either side may pursue
        it as the applicable law allows. Nothing in these Terms takes away rights you have under the consumer protection laws of the country where you live.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these Terms",
    body: (
      <p>
        We may update these Terms from time to time. The date at the top shows the latest version. If a change is material, we will give notice in the app before it takes effect.
        Continuing to use the Services after a change means you accept the updated Terms.
      </p>
    ),
  },
  {
    id: "general",
    title: "General",
    body: (
      <p>
        If any part of these Terms is found unenforceable, the rest stays in effect. Our not enforcing a right is not a waiver of it. You may not transfer your rights under these Terms
        without our consent; we may transfer ours as part of a reorganisation or sale. These Terms, with the Privacy Policy, are the whole agreement between you and Seidar about the
        Services.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: <p>Questions about these Terms: {mail}.</p>,
  },
];

export default function TermsOfUsePage() {
  return (
    <LegalPage
      title="Terms of Use"
      updated={UPDATED}
      summary={
        <ul>
          <li>Seidar is a non-custodial interface: you keep your keys, you sign every transaction, and we can&apos;t move, freeze or recover your funds.</li>
          <li>The protocols you reach through Seidar are run by others and carry their own risks. DeFi can lose you all of what you put in.</li>
          <li>Nothing in Seidar is financial advice. Data and estimates can be wrong; check before you sign.</li>
          <li>Seidar charges no fee of its own today; anything it ever charges will be shown before you sign.</li>
          <li>Don&apos;t use Seidar for anything unlawful, or if you are under 18 or in a sanctioned country.</li>
        </ul>
      }
      sections={sections}
    />
  );
}

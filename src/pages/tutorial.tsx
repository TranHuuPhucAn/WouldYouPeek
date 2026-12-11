import Head from "next/head";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import styles from "./tutorial.module.css";

const menus = [
  {
    image: "public",
    title: "Home, Library and Tutorial",
    alt: "Home is underlined beside Library and Tutorial in the main navigation.",
    caption:
      "Open Home for your starting point, browse Scenarios in Library, or return to this guide through Tutorial.",
  },
  {
    image: "guest",
    title: "Sign in or join",
    alt: "The guest menu offers Sign in and an outlined Join the lab link.",
    caption:
      "As a guest, choose Sign in to use an existing account or Join the lab to create one.",
  },
  {
    image: "player",
    title: "History and Account",
    alt: "The signed-in player’s menu shows History beside Account.",
    caption:
      "After signing in, open History to resume or review your Scenarios. Open Account to manage your account settings.",
  },
  {
    image: "creator",
    title: "Creator workspace",
    alt: "Creator appears between History and Account in the creator’s menu.",
    caption:
      "Once creator access is enabled on your account, choose Creator to build and manage Scenarios.",
  },
];

export function getStaticProps() {
  return {
    props: { indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production" },
  };
}

export default function Tutorial({ indexable }: { indexable: boolean }) {
  return (
    <div className="app-shell" lang="en">
      <Head>
        <title>Tutorial · Would You Peek?</title>
        {!indexable && <meta name="robots" content="noindex,nofollow" />}
      </Head>
      <SiteHeader viewer={null} tutorial />
      <main className="page-shell">
        <header className="page-heading">
          <h1>Tutorial</h1>
        </header>
        <div
          role="tablist"
          aria-label="Tutorial sections"
          className={styles.tabs}
        >
          <button
            type="button"
            role="tab"
            id="navigating"
            aria-selected="true"
            aria-controls="navigation-guide"
          >
            Navigating
          </button>
        </div>
        <section
          role="tabpanel"
          tabIndex={0}
          id="navigation-guide"
          aria-labelledby="navigating"
        >
          <p className={styles.intro}>
            This guide shows Home, Library and Tutorial because anyone can open
            them. Elsewhere, your menu also shows the actions available to your
            account.
          </p>
          <div className={styles.grid}>
            {menus.map(({ image, title, alt, caption }) => (
              <figure key={image} className={styles.card}>
                <div className={styles.picture}>
                  <img src={`/tutorial/${image}.png`} alt={alt} />
                </div>
                <figcaption>
                  <h2>{title}</h2>
                  <p>{caption}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

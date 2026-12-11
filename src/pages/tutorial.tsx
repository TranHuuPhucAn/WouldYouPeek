import { useRef, useState } from "react";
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

const steps = [
  {
    image: "library",
    title: "Open the Scenario Card",
    alt: "The Utility before the next fight card shows TenZ, Clove and Bind above the Open scenario link.",
    caption:
      "In the Library, open Utility before the next fight to preview the situation. Browsing the card and its detail view leaves your History untouched.",
  },
  {
    image: "detail",
    title: "Start the attempt",
    alt: "The detail view for Utility before the next fight shows Start Scenario beneath the title and phase indicator.",
    caption:
      "With a verified account, choose Start Scenario on the detail page. This begins a real attempt and adds it to History.",
  },
  {
    image: "setup",
    title: "Watch the Setup",
    alt: "Watch is highlighted as TenZ reloads his rifle near A on Bind.",
    caption:
      "Watch from TenZ’s point of view. His team is taking A while he finishes a reload. The Setup pauses at the Decision Point.",
  },
  {
    image: "decision",
    title: "Read the question at the pause",
    alt: "The Your Move prompt asks what to do as the reload finishes and the team takes A.",
    caption:
      "At the Decision Point, consider who can cover the next contact while your rifle is down.",
  },
  {
    image: "choice",
    title: "Select and lock your choice",
    alt: "Keep the rifle ready and cover the next contact is checked. The Lock in your call button appears below the options.",
    caption:
      "Select Keep the rifle ready and cover the next contact. You can change your selection until you choose Lock in your call to confirm your Locked Choice.",
  },
  {
    image: "continuation",
    title: "Watch the Continuation",
    alt: "Review is highlighted as TenZ throws Clove’s purple Meddle toward site cover.",
    caption:
      "Watch what TenZ did next. He used Meddle before returning to his rifle.",
  },
  {
    image: "results",
    title: "Compare the two actions",
    alt: "Results marks the rifle option You and the Meddle option Pro. A Continue button follows the three options.",
    caption:
      "Find your Locked Choice beside You and the source action beside Pro. Both calls are marked Defensible here. Choose Continue to reach the Debrief.",
  },
  {
    image: "debrief",
    title: "Explore the alternatives",
    alt: "Other choices is expanded in the Debrief, revealing the explanation for throwing Meddle.",
    caption:
      "In the Debrief, read Other choices. Compare the protection needed for a Meddle throw with the immediate cover your rifle could give a teammate.",
  },
];

const sections = [
  {
    title: "Navigating",
    id: "navigation-guide",
    intro:
      "This guide shows Home, Library and Tutorial because anyone can open them. Elsewhere, your menu also shows the actions available to your account.",
    pictures: menus,
  },
  {
    title: "Scenario",
    id: "scenario-guide",
    intro:
      "Follow TenZ through Utility before the next fight on Bind. These screenshots let you read a complete attempt without starting one of your own.",
    pictures: steps,
  },
];

export function getStaticProps() {
  return {
    props: { indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production" },
  };
}

export default function Tutorial({ indexable }: { indexable: boolean }) {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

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
          {sections.map(({ title, id }, index) => (
            <button
              key={id}
              ref={(button) => {
                tabs.current[index] = button;
              }}
              type="button"
              role="tab"
              id={title.toLowerCase()}
              aria-selected={selected === index}
              aria-controls={id}
              tabIndex={selected === index ? 0 : -1}
              onClick={() => setSelected(index)}
              onKeyDown={(event) => {
                let next: number;
                switch (event.key) {
                  case "ArrowLeft":
                  case "ArrowRight":
                    next = 1 - index;
                    break;
                  case "Home":
                    next = 0;
                    break;
                  case "End":
                    next = sections.length - 1;
                    break;
                  default:
                    return;
                }
                event.preventDefault();
                setSelected(next);
                tabs.current[next]?.focus();
              }}
            >
              {title}
            </button>
          ))}
        </div>
        {sections.map(({ id, title, intro, pictures }, index) => (
          <section
            key={id}
            role="tabpanel"
            tabIndex={0}
            id={id}
            aria-labelledby={title.toLowerCase()}
            hidden={selected !== index}
          >
            <p className={styles.intro}>{intro}</p>
            <div className={styles.grid}>
              {pictures.map(({ image, title, alt, caption }) => (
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
        ))}
      </main>
    </div>
  );
}

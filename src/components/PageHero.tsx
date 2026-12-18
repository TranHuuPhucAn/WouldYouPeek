import styles from "./PageHero.module.css";

export function PageHero({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <header className={`product-hero ${styles.hero}`}>
      <h1>
        {title}
        <span aria-hidden="true">.</span>
      </h1>
      <p>{description}</p>
    </header>
  );
}

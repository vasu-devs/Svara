import { Plate } from "./Plate";
import styles from "./sand.module.css";

export default function SandPage() {
  return (
    <main className={styles.cover}>
      <Plate />
      <nav aria-label="Svara">
        <a href="https://github.com/vasu-devs/Svara">GitHub</a>
        <a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/#download`}>
          Download <span aria-hidden="true">↗</span>
        </a>
      </nav>
      <div className={styles.title}>
        <h1>Svara</h1>
        <p>Voice typing that fixes itself.</p>
      </div>
    </main>
  );
}

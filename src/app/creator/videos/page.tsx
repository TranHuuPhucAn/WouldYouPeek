import { requirePageCreator } from "@/app/protected-page";
import { StudioHeader } from "@/components/creator/StudioHeader";
import styles from "@/components/creator/studio.module.css";

export default async function CreatorVideosPage() {
  await requirePageCreator("/creator/videos");
  return (
    <main className={`product ${styles.studio}`}>
      <StudioHeader active="Videos" />
      <section className={styles.placeholder}>
        <h2>Coming soon</h2>
        <p>Video uploads are paused. Use a YouTube link for new scenarios.</p>
      </section>
    </main>
  );
}

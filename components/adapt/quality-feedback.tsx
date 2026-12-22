import type { QualityReport } from "@/lib/adapt/quality";
import styles from "./adapt.module.css";

/** Plain-language result of the automatic checks on one recording. */
export function QualityFeedback({ report }: { report: QualityReport }) {
  if (!report.issues.length) return <p className={styles.good}>Clear recording.</p>;
  return (
    <ul className={styles.issues}>
      {report.issues.map(issue => (
        <li key={issue.code} data-severity={issue.severity}>
          <strong>{issue.severity === "block" ? "Can’t be used: " : "Check: "}</strong>{issue.message}
        </li>
      ))}
    </ul>
  );
}

import { INFORMATION } from "@/lib/adapt/trial/information";

/** The participant information, as in docs/adapt/trial/PARTICIPANT-INFORMATION.md. */
export function ParticipantInformation() {
  return INFORMATION.map(({ title, text, list }) => (
    <section key={title}>
      <h2>{title}</h2>
      {text.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      {list && <ul>{list.map(item => <li key={item}>{item}</li>)}</ul>}
    </section>
  ));
}

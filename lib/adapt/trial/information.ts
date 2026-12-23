/**
 * Participant information. The same text is in docs/adapt/trial/PARTICIPANT-INFORMATION.md (a test keeps them equal).
 * DRAFT for review. Words in [brackets] must be filled in before anyone is invited.
 */
export type Section = { title: string; text: string[]; list?: string[] };
export const INFORMATION: readonly Section[] = [
  { title: "What is this?", text: ["SignRelay is a website that tries to recognise signs with a camera. It makes many mistakes. We want to find out how well it works when people teach it their own signs, and how it feels to use.",
    "You are invited because you sign ASL and are 18 or older. This trial tests SignRelay. It does not test you or your signing."] },
  { title: "What will I do?", text: ["You use this page in your own browser. It takes about 30 minutes, and you can take breaks. You will:"],
    list: ["sign five everyday words", "teach SignRelay five signs of your own", "sign the words, your own signs and some other signs in a random order", "correct SignRelay when it is wrong", "do a shorter second round", "answer a few questions, if you want to"] },
  { title: "What happens to my data?", text: ["Your camera picture is used on your device and is never saved or sent. There is no sound."],
    list: ["Saved in this browser: for the signs you teach, the positions of your hands, arms and shoulders and of seven points on your head (nose, eyes, ears and corners of the mouth), and the names you give the signs. Also how often SignRelay was right.", "Never saved: video, pictures or sound.", "Never sent: anything. This page has no way to send your results.", "At the end you see the results file. It holds totals only. You decide whether to save it and give it to us."] },
  { title: "Can someone tell it is me?", text: ["The results file has no name, but it describes one person, and we know who gave it to us. We will combine it with other people’s results before we publish anything.", "These positions stay in your browser. The way a person moves can identify them, so anyone who uses the same browser profile could look at them. Use your own device, and delete the trial data when you are done."] },
  { title: "Is there any risk or benefit?", text: ["Signing in front of a camera can be tiring or frustrating, above all when SignRelay is wrong. Stop whenever you want.", "You get no direct benefit. [Say here whether participants are paid.]", "Please don’t rely on SignRelay for medical, legal, safety or other important conversations."] },
  { title: "Do I have to take part?", text: ["No. You can say no, or stop at any time, and you don’t have to give a reason. Nothing bad happens if you do.", "“Stop and delete everything” removes all trial data from this browser at once. If you already gave us your results file, ask us and we will delete it until [date when results are combined]."] },
  { title: "Who can I ask?", text: ["[Name, role and contact details of the person responsible, including a way to ask in ASL.]", "[Name and contact details of the ethics board that approved this trial, and its reference number.]"] },
];

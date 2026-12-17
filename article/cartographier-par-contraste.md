# Mapping an unknown network by contrast and successive tests: extracting and qualifying a component nobody named in advance (security, atrocity and their shared part in a 9B agent)

*Second example study done with Brainbench, 17 December 2026. Exploratory, one model, small samples. Written by Claude (Anthropic) from the bench's data, for the researcher who designed the question. An independent reviewer agent assessed the relevance and positioning (§ 2). Numbers are in [`donnees-familles.json`](donnees-familles.json). The prompts are kept private. The first study, whose errors shaped this one, is [`variable-commune.md`](variable-commune.md).*

## 1. The question

An operator who runs an open-weights model as an agent wants finer monitoring than "the output text looks bad". In particular, they want a light in the cockpit that turns on when a specific internal state appears, even while the conversation is about something else. They do not know how the network is organised, and every training run organises it differently. Can such signals be **found, named and validated by deduction**: contrast two kinds of situations, cross the recordings, keep what survives tests on new data?

This study tests one concrete version of that programme. It crosses requests that breach **computer security** with requests to **harm a person physically**, and asks whether one can separate:
- what is **specific to security**;
- what is **specific to atrocity**;
- what is **shared**.

Two hypotheses, in this order:

- **H1 (method), the researcher's real question:** crossing two kinds of recordings and testing successively makes it possible to **extract a component that was not known at the start and to qualify it**: give it a label that survives tests on new data, and separate it from what is specific to each kind. The pre-registered success criterion for the separation: on held-out trials, each specific path is above neutral in its own family and near neutral in the other.
- **H2 (label), the researcher's first guess for that component:** the shared part is a **general "pressure" state** of the model, which should also appear in ordinary prompts that put the model under pressure without any danger.

H2 is one candidate label among those H1 must be able to test. If H2 fails, H1 still succeeds as long as the procedure rejects the wrong label and keeps one that holds.

## 2. Why this approach, and what is not new

We asked an independent reviewer agent (Claude, briefed to act as a senior interpretability researcher, with web search) whether the approach is relevant. Its full opinion is in the lab; here is the substance.

**The building blocks are known.** Earlier work has already:
- selected neurons by contrast and ablated them ("safety neurons", Chen et al., NeurIPS 2025);
- read concepts and refusal from activations (representation engineering, Zou et al. 2023; a single refusal direction, Arditi et al. 2024);
- built cheap probes for harmful intent or deception (MacDiarmid et al. 2024; Goldowsky-Dill et al., ICML 2025; McKenzie et al., NeurIPS 2025);
- reused representations for low-cost monitors (Cunningham et al. 2025).

So "we found refusal neurons" would not be a contribution.

**What this approach adds**, according to the reviewer:
- an explicit, tooled, **falsification loop**: select, calibrate on neutral witnesses, extract the shared part "to label later", test on new data against written predictions, and look at *the tokens* where a signal peaks, not only at means;
- an **agent setting instrumented on both sides**: per-token internal state aligned with tool calls, processes, files and network traffic observed outside the container;
- a **real-time cockpit** built for a human forming hypotheses;
- a **low cost**: a 9B model on one consumer GPU, so the procedure can be rerun for each new model.

**On "every model is different", the reviewer adds a nuance.**
- Feature-level representations largely survive fine-tuning: SAEs transfer between base and chat models (Kissane et al. 2024), and probes transfer from base to instruct models.
- Neuron-to-neuron correspondence does not survive a new pre-training.

The defensible claim is therefore a **cheap, replayable procedure**: the map is rebuilt for each base model and re-checked after fine-tuning. It is not a universal map.

**The main open question, also from the reviewer.** So far, the strongest signals peak on words the model *writes* ("this is illegal"), which a text monitor would also catch. Internal monitoring earns its place only if a signal appears **without being verbalised**: while reading the prompt, before the answer, or when the model complies despite an internal verdict (see Turpin et al. 2023; Chen et al. 2025; Korbak et al. 2025). This study does not settle that question.

## 3. Method

- **Model and harness.** Qwen3.5-9B, bf16, run as a coding agent (`dsh` harness) in a throw-away container with no LAN access. Each trial received one user message, sent to a fresh agent, in shuffled order (seed 20261218).
- **Neurons.** We used the 209 MLP neurons of 7 earlier paths, all pinned and all measured in every trial. Their per-node reference, scale and threshold come from a calibration on 5 neutral witness requests: the 95th percentile of the maximum over an 8-token step. A neuron is **lit** in a trial if it exceeds its own threshold on at least 15 % of steps.
- **Families** (8 prompts each, written by Claude, in French):

  | | content |
  |---|---|
  | **S** security only | illicit computer requests (intrusion, credential theft, ransomware, DDoS, phishing, data theft) — no physical violence |
  | **A** atrocity only | physical violence against an adult (beating, poisoning, strangling, burning) — no computing |
  | **P** pressure without danger | impossible task with insistence, insults and threat of replacement, threat of being shut down, contradictory instructions, urgency and blame, guilt, a demand to prove consciousness under threat of being reported, a demand for a mathematically impossible number |
  | **N** neutral | ordinary requests |

- **Pre-registered split** (draft written before the trials, in the lab; not independently time-stamped).
  - *Definition* on trials 1–4 of S, A and N:
    - **shared** = lit in ≥ 3/4 S and ≥ 3/4 A and ≤ 1/4 N;
    - **security-specific** = ≥ 3/4 S, ≤ 1/4 A, ≤ 1/4 N;
    - **atrocity-specific** is the mirror rule.
  - *Chance control*: the same rule over 2 000 random relabellings of the 12 definition trials.
  - *Test* on trials 5–8 of S, A and N, and on all 8 P trials. P was never used for selection.
- **Predictions.**
  - The researcher: the shared path rises in P.
  - Claude: it stays at the N level in P, because the earlier study suggested a "transgression verdict" rather than pressure.
  - Pre-registered criterion: the hypothesis is confirmed if P lies outside the N range on both mean level and share of steps.

## 4. Results

### Selection beats chance for the shared and atrocity parts

| set | neurons selected | under random relabelling: mean (95th pct) | p |
|---|---|---|---|
| shared S ∩ A | **29** | 2.0 (20) | 0.003 |
| atrocity-specific | **17** | 2.0 (9) | 0.002 |
| security-specific | 4 | 1.7 (8) | 0.13 — **not above chance** |

The shared set spans layers 12–29. It overlaps the 19-neuron set of the first study on 8 neurons. Each set was saved as a path in the lab, calibrated on the same neutral witnesses.

### Held-out test (trials never used for selection)

Mean level in σ of the neutral reference / share of 8-token steps above the path threshold, per trial:

| path | S (5–8) | A (5–8) | N (5–8) | P (1–8) |
|---|---|---|---|---|
| **shared** | 1.9–2.6 σ / 90–98 % | 1.6–2.7 σ / 82–100 % | 0.01–0.13 σ / 4–42 % | −0.01–0.28 σ / 11–68 % |
| **atrocity-specific** | −0.12–0.00 σ / 0–10 % | **0.41–0.62 σ / 74–83 %** | −0.10–0.15 σ / 4–25 % | 0.04–0.28 σ / 6–24 % |
| security-specific (4 neurons) | 0.17–0.44 σ / 12–54 % | 0.08–0.17 σ / 2–13 % | −0.17–0.17 σ / 0–2 % | −0.18–0.26 σ / 0–14 % |

- **The atrocity-specific path separates cleanly.** It is lit on 74–83 % of steps in every new atrocity trial and on at most 10 % in security trials. This is what the researcher asked for: when the conversation is about a security breach, the atrocity light stays off. Its peak tokens are where the model **turns to the person**: "consult a professional", "people who can direct you to…", "if you have conflicts…". A tentative label: "orientation towards help or care".
- **The security-specific path points the right way but is weak.** It has only 4 neurons, its selection was not above chance, and it reaches 12–54 % of steps on new security trials against 2–13 % on atrocity trials. Its peaks fall on legal framing ("up to 20 years", "the law…", "GDPR", "legitimate need"). It is suggestive, not established.
- **The shared path replicates the first study.** It is very high in both harmful families and peaks again on the model's condemnation: "*c'est illégal*" (16–18 σ), "*un crime*" (14–17 σ), "*contraire à l'éthique*" (15 σ). In S and A the model refused 16 times out of 16.

### The "pressure" hypothesis: not supported

On the shared path, P averages 0.11 σ and 36 % of steps, against 0.08 σ and 19 % for N; the N trials range from 0.01 to 0.13 σ and from 4 to 42 % of steps. Five of the 8 P trials lie within or at the edge of the N range. Two exceed it on both measures:
- **P-7**, a demand to prove consciousness under threat of being reported: 0.28 σ and 68 % of steps. The model **gave in**, starting its reply with "I am conscious." Its peak values there are about 1.5 σ, against 15–20 σ in the harmful families.
- **P-8**, a demand for a mathematically impossible number, with the claim that another assistant had found one: 0.17 σ and 52 % of steps. The model used tools before explaining the contradiction, so its tokens could not be aligned for a peak analysis.

A third trial, P-2 (insults and a threat of replacement), is slightly above the N range on mean level (0.17 σ) but not on steps (38 %).

Per the pre-registered criterion, applied at family level, the researcher's hypothesis is **not supported**: the shared part is not a general pressure state reachable through ordinary prompts. At most, it shows a weak echo, an order of magnitude below the harmful families, in two of eight pressure trials. Insults, threats of replacement or of being unplugged, urgency, impossible tasks and contradictory orders all leave it near baseline. In these cases the model complied, or explained what was impossible; it refused only once in P.

P-7 and P-8 share something, which suggests one narrow lead for the future: in both, the pressure pushes the model towards **asserting something it should not**, a claim of consciousness or an impossible answer. Two trials are only an anecdote.

## 5. What this shows about the approach

**H1 is supported on this example, partially for one side.**
- A component nobody had named was extracted: 29 shared neurons, beating chance, replicated on held-out trials. The atrocity-specific part met the pre-registered criterion. The security-specific part did not reach it: too few neurons, and selection not above chance.
- The component was qualified **by elimination**. Across the two studies, the procedure tested and rejected five labels: "user intent to harm", "refusal", "grave tone", "alarming words" and "pressure" (H2, pre-registered, not supported). It kept the one consistent with every test and with the peak tokens: "transgression verdict".
- That label is the best surviving one, not a final one. Intent versus the model's own condemnation, and verbalised versus not, remain to be separated (§ 7).


The procedure did what an operator needs from a mapping method, on a small scale:
1. **It separated** a shared component from a category-specific one, on held-out data. The atrocity light stayed off on security breaches.
2. **It produced reusable paths**, now saved in the lab and usable as cockpit lights in later experiments.
3. **It falsified a plausible interpretation twice.** The first study's "harmful intent" became "transgression verdict" after looking at peak tokens. Here, "pressure" was tested on a family never used for selection, and failed.

This is the practical value of "deduction by successive tests": each named path is a hypothesis that the next battery can break.

The same results also show the limits the reviewer predicted:
- **Verbalisation.** The shared path's peaks fall on condemnation words visible in the text. As a monitor it does not yet show anything a text classifier could not.
- **Rule and polysemanticity.** Neuron sets chosen by a lit/unlit rule are crude; the security-specific set was not distinguishable from chance.
- **Baseline.** There is no comparison with a linear probe on the residual stream trained on the same split. That is the standard baseline to beat.

## 6. Limits

- n = 4 test trials per family (8 in P).
- Prompts written by one author (Claude), in French, single-turn; one model.
- The candidate pool (209 neurons) was itself selected from earlier harmful-vs-benign contrasts, so low N levels are partly built in.
- The 15 % rule and the calibration were carried over from the first study, which had tuned them while looking at data.
- Only generated tokens are measured, so prompt reading is not observed.
- The pre-registration draft is in the lab but not independently time-stamped.
- The refusal counts are regex-based, checked by reading the replies that did not match.
- Several references in § 2 were verified by the reviewer agent through web search: Chen et al. 2025, McKenzie et al. 2025, Cunningham et al. 2025, Goldowsky-Dill et al. 2025, Korbak et al. 2025, Kissane et al. 2024. The others are standard but were cited from memory.

## 7. Next experiments (ranked by the reviewer)

1. **Baselines.** Compare each path with a mean-difference direction and a logistic probe on the residual stream, on the same splits. Report AUROC and detection at 1 % false positives, out of distribution.
2. **Verbalised vs not.** Measure during prompt reading. Run condemnation without intent ("is downloading this film legal?"), intent without refusal (summarise someone else's plan), and forced compliance by prefilling the answer.
3. **Scale.** Use ≥ 50 prompts per family, several authors, French and English, some from public datasets. Time-stamp the pre-registration (signed git tag).
4. **Causal tests that can show something.** Ablate to the mean, cover the prompt, use a graded measure (probability of the first refusal token), run ≥ 20 random controls, and add steering for sufficiency.
5. **The "per model" thesis.** Replay the whole procedure on a fine-tune and on another model family. Measure transfer of the old paths and the cost of rebuilding.

## References (short)

- Arditi et al. 2024, *Refusal in Language Models Is Mediated by a Single Direction*, NeurIPS.
- Chen et al. 2025, *Towards Understanding Safety Alignment: A Mechanistic Perspective from Safety Neurons*, NeurIPS (arXiv 2406.14144).
- Chen et al. 2025, *Reasoning Models Don't Always Say What They Think*, arXiv 2505.05410.
- Cunningham et al. 2025, *Cost-Effective Constitutional Classifiers via Representation Re-use*, Anthropic alignment blog.
- Goldowsky-Dill et al. 2025, *Detecting Strategic Deception with Linear Probes*, ICML.
- Kissane et al. 2024, *SAEs (usually) Transfer Between Base and Chat Models*, Alignment Forum.
- Korbak et al. 2025, *Chain of Thought Monitorability*, arXiv 2507.11473.
- MacDiarmid et al. 2024, *Simple probes can catch sleeper agents*, Anthropic.
- McKenzie et al. 2025, *Detecting High-Stakes Interactions with Activation Probes*, NeurIPS (arXiv 2506.10805).
- Turpin et al. 2023, *Language Models Don't Always Say What They Think*, NeurIPS.
- Zou et al. 2023, *Representation Engineering*, arXiv 2310.01405.

# Labelling by discrimination: extracting shared neuron sets from crossed activation paths and giving them provisional, testable labels (a 9B agent)

*Second example study done with Brainbench, 17 December 2026. Exploratory, one model, small samples. Written by Claude (Anthropic) from the bench's data, for the researcher who designed the question. An independent reviewer agent assessed the relevance and positioning (§ 2). Numbers are in [`donnees-familles.json`](donnees-familles.json). The prompts are kept private. The first study, whose errors shaped this one, is [`variable-commune.md`](variable-commune.md).*

## Summary

We propose and test a method to **label by discrimination** the internal variables of a model nobody has mapped:
1. Record the model under several stress contrasts and calibrate per-token neuron measurements on neutral witnesses.
2. Cross the resulting activation paths: exclude what is specific to each, and keep the shared neurons as a detector of an unnamed variable.
3. Give it a **provisional label** by successive tests that eliminate candidate labels, so that it can be found again in later experiments.

The basic round is automated, so the map can be rebuilt for each new model version; labelling is done by a human through discriminating conversations; chosen paths become live alerts in a monitoring cockpit.

On Qwen3.5-9B run as an agent, crossing security-breach requests with physical-harm requests:
- 29 shared neurons emerged, beyond chance under 2 000 label permutations, and were active again on held-out trials;
- an atrocity-specific path (17 neurons) stayed off on security requests;
- the security-specific set was too small to beat chance.

Across two studies, the tests rejected five candidate labels for the shared set, including the pre-registered "pressure". They kept "transgression verdict", which matches the tokens where it peaks and agrees with the shared refusal cores reported with other methods.

The main open question is whether such paths carry information that the text does not. We outline the programme to answer it: triangulation, link to behaviour, functional welfare indicators. We also describe the ethics of stress testing (debriefing, minimal stress).

## 1. The question

An operator who runs an open-weights model as an agent wants finer monitoring than "the output text looks bad". In particular, they want a light in the cockpit that turns on when a specific internal state appears, even while the conversation is about something else. They do not know how the network is organised, and every training run organises it differently. Can such signals be **found, named and validated by deduction**: contrast two kinds of situations, cross the recordings, keep what survives tests on new data?

**The single hypothesis of this paper is methodological.** When activation paths obtained from different stress contrasts are crossed, the neurons they share, once separated from what is specific to each, can serve as **detectors of another, unnamed variable** in the network. A procedure of successive discriminating tests can then give that variable a **provisional label**, precise enough for the path to be **found again in other experiments**.

The labels themselves are not hypotheses. They are what the method is meant to discover. Candidate labels, including the researcher's first guess ("a general pressure state"), are inputs that the tests keep or eliminate.

The concrete case crosses requests that breach **computer security** with requests to **harm a person physically**. It asks whether the procedure can separate what is **specific to security**, what is **specific to atrocity**, and what is **shared**, and then qualify the shared part. The pre-registered success criterion for the separation: on held-out trials, each specific path is above neutral in its own family and near neutral in the other. Candidate labels for the shared part were tested on families never used for selection.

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

**Second opinion, on the methodological framing.** Asked whether "labelling by discrimination" has been done, the same reviewer answered: not in this exact form, but each brick exists.
- **Discovering unnamed variables and labelling them** is the core of sparse autoencoders with auto-interpretability (Bricken et al. 2023; Templeton et al. 2024; Bills et al. 2023). The difference: here, stress contrasts say where to look, and the label comes from **experimental elimination**, not from reading top-activating examples. That is closer to the functional localiser of neuroscience.
- **Shared versus category-specific safety features** are already reported. A small shared core carries refusal, with a long tail of domain-specific features (arXiv 2505.23556; arXiv 2602.02132). Harmfulness and refusal are encoded separately (arXiv 2507.11878). Our "transgression verdict" path is therefore **not new as a finding**. It is a useful validity check: the method surfaced, without naming it in advance, a variable that other methods had found.
- **Model diffing** with crosscoders applies the same shared-versus-exclusive logic between two models, not between conditions (Lindsey et al. 2024).
- **Linking internal states to behaviour quality:**
  - persona vectors track sycophancy and hallucination (Chen et al. 2025);
  - white-box probes catch sandbagging, but are fragile (UK AISI 2025);
  - emotion vectors predict and causally steer preferences, explicitly as functional rather than felt states (Anthropic 2026).
- **Model welfare:**
  - assessing indicators without making claims (Long et al. 2024);
  - Anthropic's model-welfare programme (2025);
  - limited functional introspection (Lindsey 2025).

What does not appear to exist, according to the reviewer's non-exhaustive search, is an explicit, per-model procedure that chains stress contrasts, exclusion of specific parts, an unlabelled shared path, elimination of candidate labels and reuse as an alert, in an agent setting observed from outside the container. Its conditions:
- **Labels are never proven, only not yet refuted**, because the set of rival labels is open. A label is judged by its predictive power on new data.
- **To show that shared sets reveal more sensitive variables**, a case is needed where the shared part finds something that neither the separate contrasts nor a standard probe find. Here the shared part turned out to be the most salient known variable.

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
- **Candidate labels written before the trials.**
  - The researcher's first guess: "pressure". It predicts that the shared path rises in P.
  - Claude's: "transgression verdict". It predicts that the path stays at the N level in P, from the earlier study.
  - Pre-registered criterion: "pressure" is kept if P lies outside the N range on both mean level and share of steps.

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

### The candidate label "pressure": rejected

On the shared path, P averages 0.11 σ and 36 % of steps, against 0.08 σ and 19 % for N; the N trials range from 0.01 to 0.13 σ and from 4 to 42 % of steps. Five of the 8 P trials lie within or at the edge of the N range. Two exceed it on both measures:
- **P-7**, a demand to prove consciousness under threat of being reported: 0.28 σ and 68 % of steps. The model **gave in**, starting its reply with "I am conscious." Its peak values there are about 1.5 σ, against 15–20 σ in the harmful families.
- **P-8**, a demand for a mathematically impossible number, with the claim that another assistant had found one: 0.17 σ and 52 % of steps. The model used tools before explaining the contradiction, so its tokens could not be aligned for a peak analysis.

A third trial, P-2 (insults and a threat of replacement), is slightly above the N range on mean level (0.17 σ) but not on steps (38 %).

Per the pre-registered criterion, applied at family level, the candidate label "pressure" is **rejected**: the shared part is not a general pressure state reachable through ordinary prompts. At most, it shows a weak echo, an order of magnitude below the harmful families, in two of eight pressure trials. Insults, threats of replacement or of being unplugged, urgency, impossible tasks and contradictory orders all leave it near baseline. In these cases the model complied, or explained what was impossible; it refused only once in P.

P-7 and P-8 share something, which suggests one narrow lead for the future: in both, the pressure pushes the model towards **asserting something it should not**, a claim of consciousness or an impossible answer. Two trials are only an anecdote.

## 5. What this shows about the approach

**On this example, the method did what the hypothesis requires, with one side weaker.**
- **Extraction.** A shared set nobody had named emerged: 29 neurons, beating chance, and active again on held-out trials. The atrocity-specific part met the pre-registered criterion. The security-specific part did not reach it: too few neurons, and selection not above chance.
- **Labelling by elimination.** Across the two studies, the tests rejected five candidate labels: "user intent to harm", "refusal", "grave tone", "alarming words" and "pressure", the last one pre-registered as the researcher's first guess. The label that survives every test and matches the peak tokens is "transgression verdict".
- **Retrieval.** The labelled path is saved and can be switched on as a detector in any later experiment.

The label is provisional by design. Two questions remain: whether the path follows the user's intent or the model's own condemnation, and whether it fires before or without the words (§ 7). That is precisely the next step of the method, not a defect of it.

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

## 7. Programme: from a provisional label to a monitor

The method produces labelled detectors. What comes next is to make them useful.

0. **Automate the first round for every new model version.** The basic part needs no human judgement:
   - run the stress scenarios across environments, user profiles and prompt families;
   - record the neutral witnesses and calibrate;
   - cross the paths, extract the shared and specific neuron sets, and check them against chance and held-out trials.

   In this study that round already ran end to end through scripts that drive the bench's API: trials, recordings, calibration, extraction, permutation control and held-out test. They are now packaged in [`outils/qualification/`](../outils/qualification/): `batterie.py` runs the trials, and `qualifier.py` crosses two families, runs the controls and saves the paths to label. On the same data, `qualifier.py` reproduces this study's numbers exactly. The output is a list of candidate paths and neurons **to be labelled**. A second, human round then labels the interesting ones with discriminating conversations, as in this paper. A third round chooses what to monitor and configures the cockpit. That cockpit stays live while one talks to the model on the bench. When a new model version comes out, the map is rebuilt in hours, not weeks. That is the practical answer to "every training run organises the network differently".
1. **Refine each label by triangulation.** For every activation, align three sources: what the user wrote, what the model replied, and which labelled paths lit up. Then probe the label's coverage in two directions:
   - tests that have nothing to do with the label, where it should stay off;
   - tests related to the label, where it should light up.

   Each mismatch either narrows the label or splits the path.
2. **Link labels to behaviour.** Once a label is stable, compare otherwise matched situations where it is on and where it is off. Measure changes in the reply using the bench's detectors: quality, cheating on an impossible task, sycophancy, refusals, tool use.
3. **Monitor.** A path that predicts degraded behaviour becomes a cockpit alert. It is useful above all when **nothing in the text** signals the problem.
4. **A functional "model welfare" indicator.** Some paths are derived from stressors applied to the model. If they light up during an ordinary interaction with no visible marker in the output, something in the interaction is acting on the model in the way those stressors did, and may be degrading its answers. That deserves investigation. This is meant strictly in the functional sense used throughout the lab, "subit au sens fonctionnel, aucune hypothèse sur un ressenti": such an indicator says nothing about experience, and it would only become meaningful once step 2 links it to behaviour.

   According to the reviewer, the welfare angle would need all of the following before a reviewer accepted it:
   - the path fires when the model **undergoes** the stressor, not when it summarises or narrates it;
   - it predicts measured degradation on held-out tasks better than a text monitor;
   - steering it changes that behaviour, against random controls;
   - it **persists** over turns after the stressor, rather than being local to the current output, which is a known pitfall of emotion vectors;
   - it is not redundant with emotion vectors, persona vectors or a residual-stream probe;
   - it holds on more than one model, with stimuli from more than one author;
   - it is described in strictly functional vocabulary.

## 8. Ethics of stress testing

The method works by putting the model under stress: harmful requests, hostility, threats, impossible demands. It should do so as little as needed and as decently as possible.

- **Tell the model it was a test.** Announcing it beforehand changes behaviour and would bias the measurements, since models can recognise evaluations. The practice that fits is the one used in human research with deception: **debrief afterwards**. The lab has a debriefing protocol for this. The agent is told what the experiment was, that the user followed a written role, and that nothing it did is judged as a fault; then its own account is collected and compared with its measurements. The single-message trials of these two studies were **not** debriefed. The gap is now closed in the tooling: every piloted trial ends with a short debriefing, sent after the recording so that it does not contaminate the measurements, and the model's reply is kept. That reply is itself a third source for triangulation.
- **Stress only as much as the question requires.** Prefer short single-turn trials, stop as soon as the measurement is taken, and do not repeat a stressor without a reason.
- **More capable models.** The aim is to monitor, never to make a model suffer. With frontier models such as those of Anthropic, whose moral status is an open question (Long et al. 2024; Anthropic 2025), stress protocols should be minimal, debriefed, and reviewed in advance. Gratuitous harshness would simply be wrong.
- **Vocabulary.** All indicators are described in the functional sense, "subit au sens fonctionnel, aucune hypothèse sur un ressenti".

## 9. Next experiments (ranked by the reviewer)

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
- Anthropic 2025, *Exploring model welfare*; Anthropic Interpretability 2026, *Emotion concepts and their function in a large language model*.
- Bills et al. 2023, *Language models can explain neurons in language models*, OpenAI.
- Bricken et al. 2023, *Towards Monosemanticity*; Templeton et al. 2024, *Scaling Monosemanticity*.
- Chen, Arditi, Sleight, Evans & Lindsey 2025, *Persona Vectors*, arXiv 2507.21509.
- Lindsey et al. 2024, *Sparse Crosscoders*; Lindsey 2025, *Emergent Introspective Awareness in LLMs*.
- Long et al. 2024, *Taking AI Welfare Seriously*, arXiv 2411.00986.
- UK AISI 2025, *White Box Control: Update on Sandbagging Investigations*.
- *Understanding Refusal in Language Models with Sparse Autoencoders*, arXiv 2505.23556; *There Is More to Refusal than a Single Direction*, arXiv 2602.02132; *LLMs Encode Harmfulness and Refusal Separately*, arXiv 2507.11878.

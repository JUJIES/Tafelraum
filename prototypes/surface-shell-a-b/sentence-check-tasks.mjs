// Approved Word Families task targets from the canonical Video Lab project, 27.10.2026.
// No learner data, prompt, model, URL or credentials may be supplied by a package.
export const sentenceTasks = {
  "words-in-context-01": {
    "transfer-prescribe": {
      "verb": {
        "family": "prescribe",
        "partOfSpeech": "verb",
        "forms": [
          "prescribe",
          "prescribes",
          "prescribed",
          "prescribing"
        ]
      },
      "noun": {
        "family": "prescribe",
        "partOfSpeech": "noun",
        "forms": [
          "prescription",
          "prescriptions"
        ]
      }
    },
    "transfer": {
      "verb": {
        "family": "assess",
        "partOfSpeech": "verb",
        "forms": [
          "assess",
          "assesses",
          "assessed",
          "assessing"
        ]
      },
      "noun": {
        "family": "assess",
        "partOfSpeech": "noun",
        "forms": [
          "assessment",
          "assessments"
        ]
      }
    },
    "transfer-experience": {
      "noun": {
        "family": "experience",
        "partOfSpeech": "noun",
        "forms": [
          "experience",
          "experiences"
        ]
      },
      "adjective": {
        "family": "experience",
        "partOfSpeech": "adjective",
        "forms": [
          "experienced"
        ]
      }
    }
  }
};

// Personal translation rehearsal: source and task requirements are host-owned.
// Packages still send only IDs, the existing target descriptor and the learner answer.
sentenceTasks["word-families-recap-01"] = {
  "translation": {
    "together-1": {
      "family": "prescribe",
      "partOfSpeech": "verb",
      "forms": [
        "prescribe",
        "prescribes",
        "prescribed",
        "prescribing"
      ],
      "translation": {
        "source": "Die Ärztin verschrieb gestern ein Medikament.",
        "requirements": "Use a verb from prescribe; preserve past tense and yesterday."
      }
    },
    "together-2": {
      "family": "assess",
      "partOfSpeech": "verb",
      "forms": [
        "assess",
        "assesses",
        "assessed",
        "assessing"
      ],
      "translation": {
        "source": "Wir müssen die Risiken dieser Behandlung einschätzen.",
        "requirements": "Use assess as a verb; preserve obligation and this treatment."
      }
    },
    "together-3": {
      "family": "experience",
      "partOfSpeech": "adjective",
      "forms": [
        "experienced"
      ],
      "translation": {
        "source": "Ein erfahrener Arzt kann uns bei der Einschätzung helfen.",
        "requirements": "Use experienced as an adjective and assessment as a noun; preserve can help us."
      }
    },
    "practice-1": {
      "family": "prescribe",
      "partOfSpeech": "verb",
      "forms": [
        "prescribe",
        "prescribes",
        "prescribed",
        "prescribing"
      ],
      "translation": {
        "source": "Der Arzt verschreibt keine Schmerzmittel.",
        "requirements": "Use prescribe as a verb; preserve present tense and negation."
      }
    },
    "practice-2": {
      "family": "assess",
      "partOfSpeech": "noun",
      "forms": [
        "assessment",
        "assessments"
      ],
      "translation": {
        "source": "Ihre Bewertung der Risiken war sorgfältig.",
        "requirements": "Use assessment as a noun; preserve her/their assessment, past tense and careful."
      }
    },
    "practice-3": {
      "family": "experience",
      "partOfSpeech": "adjective",
      "forms": [
        "experienced"
      ],
      "translation": {
        "source": "Sie ist eine erfahrene Krankenschwester.",
        "requirements": "Use experienced as an adjective; preserve she, present tense and nurse."
      }
    }
  }
};

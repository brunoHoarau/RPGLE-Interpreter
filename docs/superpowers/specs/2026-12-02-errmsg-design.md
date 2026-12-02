# ERRMSG sur les écrans

- Modèle `displays.json` : `errorMessages: [{ text, if? }]` au niveau du format ; DDS : `ERRMSG('texte')` (record), conditionné par une ligne d'indicateurs.
- À l'écriture (WRITE/EXFMT), les messages dont la condition est vraie forment `Screen.errors` (ordre de déclaration). Le READ n'est pas bloqué : les zones reviennent normalement (le clavier verrouillé jusqu'à Reset n'est pas simulé).
- Panneau : le premier message en ligne 24 ; l'erreur de saisie du simulateur (`message`) reste prioritaire.
- Refusés (jamais ignorés) : `ERRMSGID`, `MSGCON`, indicateur de réponse d'`ERRMSG`, sous-fichiers de messages.

## À vérifier sur IBM i
Plusieurs ERRMSG actifs sur un même format (un seul en ligne 24 ? ordre ?), ERRMSG sur un format fenêtre (ligne de message de la fenêtre, `*NOMSGLIN`), effet du message sur l'indicateur de réponse.

import type { TranslationDictionary } from '@stream-io/stream-agents-react';

/** The words of Stream's views that name the assistant, which here is Juno rather than "the agent". */
export const JUNO_ENGLISH = {
  'voice.trouble.cantHear.text':
    "Juno can't hear you right now: speech recognition isn't working.",
  'voice.trouble.cantAnswer.text':
    "Juno can't answer right now: its model isn't working.",
  'voice.trouble.cantSpeak.text':
    "Juno can't speak right now: its voice isn't working.",
  'voice.trouble.failed.text': "Something went wrong on Juno's side.",
} as const satisfies TranslationDictionary;

/**
 * Every word of Stream's views in Italian: an example of a whole dictionary, which an app hands
 * to `AgentTranslationProvider` under its language code. Words with a value keep its
 * `{{ placeholder }}`; plurals are a key's `_one` and `_other` forms. A key left out shows its
 * English. The page's own words around the views stay English.
 */
export const JUNO_ITALIAN = {
  // The session.
  'session.emptyState.title': 'Come posso aiutarti?',
  'session.emptyState.description':
    'Chiedi qualsiasi cosa per iniziare la conversazione.',
  'session.connecting.label': 'Connessione…',
  'session.connectionFailed.title': 'Connessione non riuscita',
  'session.offline.title': 'Sei offline',
  'session.offline.description': 'Controlla la connessione e riprova.',
  'session.outOfCredit.title': 'Limite di utilizzo raggiunto',
  'session.outOfCredit.description':
    'Questa app ha esaurito per ora il tempo di Juno a sua disposizione. Riprova più tardi.',
  'session.offlineBanner.text':
    'Sei offline. I messaggi verranno inviati quando tornerai online.',
  'session.messageList.loadingOlder.accessibilityLabel':
    'Caricamento dei messaggi precedenti',
  'session.messageList.scrollToLatest.accessibilityLabel':
    "Vai all'ultimo messaggio",

  // Shared by many views.
  'common.cancel.label': 'Annulla',
  'common.close.label': 'Chiudi',
  'common.copied.label': 'Copiato',
  'common.copy.label': 'Copia',
  'common.dismiss.label': 'Ignora',
  'common.edit.label': 'Modifica',
  'common.retry.label': 'Riprova',
  'common.save.label': 'Salva',
  'common.search.label': 'Cerca',
  'common.share.label': 'Condividi',
  'common.tryAgain.label': 'Riprova',

  // The composer.
  'composer.input.placeholder': 'Chiedi qualsiasi cosa',
  'composer.input.accessibilityLabel': 'Messaggio',
  'composer.send.accessibilityLabel': 'Invia',
  'composer.stop.accessibilityLabel': 'Interrompi',
  'composer.startVoice.accessibilityLabel': 'Avvia la modalità vocale',
  'composer.addAttachments.accessibilityLabel': 'Aggiungi allegati',
  'composer.camera.label': 'Fotocamera',
  'composer.photos.label': 'Foto',
  'composer.files.label': 'File',
  'composer.agentActions.accessibilityLabel': 'Azioni di Juno',
  'composer.chatOptions.accessibilityLabel': 'Opzioni della chat',
  'composer.chatOptions.remove.accessibilityLabel': 'Rimuovi {{ title }}',
  'composer.chatOptions.thinkHarder.title': 'Ragiona di più',
  'composer.chatOptions.thinkHarder.description':
    'Richiede più tempo, per una risposta più accurata.',
  'composer.attachment.remove.accessibilityLabel': 'Rimuovi {{ name }}',
  'composer.attachment.removed.accessibilityLabel': '{{ name }} rimosso',
  'composer.attachment.unknownFileName.label': 'Nome del file sconosciuto',
  'composer.attachments.limitReached.error':
    'Rimuovi un allegato per aggiungerne un altro.',
  'composer.attachments.leftOut.error_one':
    'A un messaggio si può aggiungere un solo allegato.',
  'composer.attachments.leftOut.error_other':
    'A un messaggio si possono aggiungere al massimo {{ count }} allegati. Gli altri sono stati esclusi.',
  'composer.attachments.failed.error_one':
    'Non è stato possibile aggiungere un allegato.',
  'composer.attachments.failed.error_other':
    'Non è stato possibile aggiungere {{ count }} allegati.',
  'composer.files.attached.accessibilityLabel_one': '{{ count }} file allegato',
  'composer.files.attached.accessibilityLabel_other':
    '{{ count }} file allegati',
  'composer.files.onlyOne.error':
    'A un messaggio si può allegare un solo file PDF o Word.',
  'composer.files.tooLarge.error':
    '{{ name }} è troppo grande. Un file può pesare al massimo {{ megabytes }} MB.',
  'composer.files.unsupported.error':
    'Si possono aggiungere solo foto, PDF e file Word.',
  'composer.photos.unsupported.error': 'Si possono aggiungere solo foto.',
  'composer.photo.failed.accessibilityLabel':
    'Impossibile caricare la foto {{ position }} di {{ total }}',
  'composer.photos.attached.accessibilityLabel_one':
    '{{ count }} foto allegata',
  'composer.photos.attached.accessibilityLabel_other':
    '{{ count }} foto allegate',
  'composer.photos.failed.error_one':
    'Non è stato possibile aggiungere una foto.',
  'composer.photos.failed.error_other':
    'Non è stato possibile aggiungere {{ count }} foto.',
  'composer.dictation.start.accessibilityLabel': 'Avvia la dettatura',
  'composer.dictation.stop.accessibilityLabel': 'Interrompi la dettatura',
  'composer.dictation.cancel.accessibilityLabel': 'Annulla la dettatura',
  'composer.dictation.transcribing.label': 'Trascrizione…',
  'composer.dictation.deniedBrowser.error':
    'Il riconoscimento vocale non è consentito. Controlla le autorizzazioni del browser.',
  'composer.suggestions.label': 'Suggerimenti',
  'composer.suggestions.showAll.description': 'Mostra tutti i suggerimenti',

  // The history.
  'history.open.label': 'Apri la barra laterale',
  'history.close.label': 'Chiudi la barra laterale',
  'history.sidebar.label': 'Conversazioni',
  'history.header.title': 'Chat',
  'history.newChat.label': 'Nuova chat',
  'history.search.label': 'Cerca',
  'history.search.clear.accessibilityLabel': 'Cancella la ricerca',
  'history.group.pinned': 'In evidenza',
  'history.group.today': 'Oggi',
  'history.group.previous7Days': 'Ultimi 7 giorni',
  'history.group.earlier': 'Meno recenti',
  'history.untitled.label': 'Nuova conversazione',
  'history.row.more.label': 'Altre opzioni',
  'history.row.pin.label': 'Metti in evidenza',
  'history.row.unpin.label': 'Togli da In evidenza',
  'history.row.rename.label': 'Rinomina',
  'history.row.delete.label': 'Elimina',
  'history.rename.label': 'Titolo della conversazione',
  'history.delete.title': 'Eliminare la conversazione?',
  'history.delete.description':
    '«{{ title }}» verrà eliminata definitivamente.',
  'history.empty.title': 'Ancora nessuna conversazione',
  'history.empty.description': 'Inizia una chat e la troverai qui',
  'history.noResults.title': 'Nessuna conversazione trovata',
  'history.noResults.description':
    "Prova un'altra parola o controlla l'ortografia",
  'history.failed.title': 'Non è stato possibile caricare le conversazioni',
  'history.changeFailed.text': 'Non è stato possibile salvare la modifica',

  // Messages.
  'message.actions.accessibilityLabel': 'Azioni sulla risposta',
  'message.actions.regenerate.label': 'Rigenera',
  'message.actions.ratePositive.label': 'Risposta utile',
  'message.actions.rateNegative.label': 'Risposta non utile',
  'message.edit.accessibilityLabel': 'Modifica il messaggio',
  'message.attachment.image.label': 'Immagine',
  'message.attachment.file.label': 'File',
  'message.branchSwitcher.previous.accessibilityLabel': 'Versione precedente',
  'message.branchSwitcher.next.accessibilityLabel': 'Versione successiva',
  'message.branchSwitcher.versionOf.accessibilityLabel':
    'Versione {{ index }} di {{ total }}',
  'message.markdown.footnotes.label': 'Note',
  'message.media.download.label': 'Scarica',
  'message.media.imageTile.accessibilityLabel':
    'Immagine {{ index }} di {{ count }}',
  'message.media.loading.label': 'Caricamento del video',
  'message.media.next.label': 'Successiva',
  'message.media.pauseVideo.label': 'Metti in pausa il video',
  'message.media.playVideo.label': 'Riproduci il video',
  'message.media.position.label': '{{ index }} di {{ count }}',
  'message.media.previous.label': 'Precedente',
  'message.media.showMore.accessibilityLabel': 'Mostra altri {{ count }}',
  'message.media.videoFailed.accessibilityLabel': 'Ricarica il video',
  'message.media.videoTile.accessibilityLabel':
    'Video {{ index }} di {{ count }}',
  'message.markdown.footnoteBack.accessibilityLabel':
    'Torna al riferimento {{ label }}',
  'message.markdown.imageLink.accessibilityLabel':
    'Immagine: {{ description }}',
  'message.sources.label': 'Fonti',

  // Reasoning.
  'reasoning.thinking.label': 'Sto pensando…',
  'reasoning.thinkingFor.label': 'Sto pensando… {{ duration }}',
  'reasoning.thoughtFor.label': 'Ha pensato per {{ duration }}',
  'reasoning.thoughtProcess.label': 'Ragionamento',

  // Tool calls, their approvals and sign-ins.
  'toolCall.status.awaitingApproval.label': 'In attesa di approvazione',
  'toolCall.status.awaitingAuthorization.label': "In attesa dell'accesso",
  'toolCall.status.cancelled.label': 'Annullato',
  'toolCall.status.declined.label': 'Rifiutato',
  'toolCall.status.failed.label': 'Non completato',
  'toolCall.failureDetails.label': 'Dettagli',
  'toolCall.approval.allow.label': 'Consenti',
  'toolCall.approval.dontAllow.label': 'Non consentire',
  'toolCall.approval.whatItSends.label': 'Cosa invia',
  'toolCall.approval.answerNotSent.error':
    'Non è stato possibile inviare la risposta. Riprova.',
  'toolCall.authorization.connect.label': 'Connetti',
  'toolCall.authorization.connecting.label': 'Connessione…',
  'toolCall.authorization.notNow.label': 'Non ora',
  'toolCall.authorization.connectedTo.label': 'Connesso a {{ provider }}',
  'toolCall.authorization.notConnected.label': 'Non connesso',
  'toolCall.authorization.expired.text': 'Questo accesso è scaduto.',
  'toolCall.authorization.didntComplete.text':
    "L'accesso non è stato completato.",
  'toolCall.authorization.couldntOpen.error':
    "Non è stato possibile aprire l'accesso. Riprova.",

  // The agent's question, and its plan.
  'question.needsInput.label': 'Serve una tua risposta',
  'question.answer.label': 'La tua risposta',
  'question.submit.label': 'Invia',
  'question.skip.label': 'Salta',
  'question.answered.text': 'Hai risposto: {{ answer }}',
  'question.skipped.text': 'Hai saltato questa domanda.',
  'question.expired.text': 'Non è più in attesa di una risposta.',
  'plan.header.title': 'Piano',
  'plan.progress.label': '{{ done }} di {{ total }} completati',
  'plan.step.done.label': 'Completato',
  'plan.step.inProgress.label': 'In corso',
  'plan.step.notStarted.label': 'Non iniziato',
  'plan.step.skipped.label': 'Saltato',

  // Charts.
  'chart.accessibilityLabel': 'Grafico',
  'chart.withSeries.accessibilityLabel': 'Grafico: {{ series }}',
  'chart.loading.label': 'Caricamento del grafico…',

  // Voice.
  'voice.state.connecting.label': 'Connessione',
  'voice.state.ready.label': 'Pronto',
  'voice.state.listening.label': 'In ascolto',
  'voice.state.thinking.label': 'Sta pensando',
  'voice.state.speaking.label': 'Sta parlando',
  'voice.state.workingOn.label': 'Sta lavorando a {{ skills }}',
  'voice.agent.accessibilityLabel': 'Juno: {{ state }}',
  'voice.talk.label': 'Parla',
  'voice.startCall.accessibilityLabel': 'Avvia la chiamata vocale',
  'voice.retryCall.accessibilityLabel': 'Riprova la chiamata vocale',
  'voice.mute.accessibilityLabel': 'Disattiva il microfono',
  'voice.unmute.accessibilityLabel': 'Attiva il microfono',
  'voice.hangUp.accessibilityLabel': 'Riaggancia',
  'voice.cameraOn.accessibilityLabel': 'Attiva la fotocamera',
  'voice.cameraOff.accessibilityLabel': 'Disattiva la fotocamera',
  'voice.resumeAudio.accessibilityLabel': "Tocca per sentire l'agente",
  'voice.openChat.accessibilityLabel': 'Apri la chat',
  'voice.call.assistant.title': 'Assistente',
  'voice.call.connecting.label': 'Connessione in corso...',
  'voice.thinking.text': 'Sto pensando...',
  'voice.chatPrompt.options.label_one':
    'Ho messo {{ count }} opzione nella chat',
  'voice.chatPrompt.options.label_other':
    'Ho messo {{ count }} opzioni nella chat',
  'voice.chatPrompt.something.label': 'Ho messo qualcosa nella chat',
  'voice.bar.title': 'In chiamata vocale',
  'voice.bar.muted.label': 'Microfono disattivato · {{ duration }}',
  'voice.bar.open.accessibilityHint': 'Apre la chiamata',
  'voice.call.duration.label': 'Chat vocale · {{ duration }}',
  'voice.call.failed.label': 'Chat vocale non riuscita',
  'voice.call.cancelled.label': 'Chat vocale annullata',
  'voice.permission.title': 'Parla con {{ name }}',
  'voice.permission.description':
    "Consenti l'accesso al microfono così l'agente può sentirti. L'audio viene usato solo durante la chiamata.",
  'voice.permission.continue.label': 'Continua',
  'voice.permission.notNow.label': 'Non ora',
  'voice.muted.text': 'Il tuo microfono è disattivato',
  'voice.trouble.cantHear.text':
    'Juno non riesce a sentirti: il riconoscimento vocale non funziona.',
  'voice.trouble.cantAnswer.text':
    'Juno non riesce a rispondere: il suo modello non funziona.',
  'voice.trouble.cantSpeak.text':
    'Juno non riesce a parlare: la sua voce non funziona.',
  'voice.trouble.failed.text': 'Qualcosa è andato storto dalla parte di Juno.',
} as const satisfies TranslationDictionary;

/** The dictionaries the page hands to `AgentTranslationProvider`, by language code. */
export const JUNO_TRANSLATIONS = { en: JUNO_ENGLISH, it: JUNO_ITALIAN };

/**
 * The language the views show: `?lang=it` in the address picks one, else the browser's own where
 * there is a dictionary for it, else English.
 */
export function pageLanguage(
  search = typeof location === 'undefined' ? '' : location.search,
  preferred: readonly string[] = typeof navigator === 'undefined'
    ? []
    : navigator.languages,
): keyof typeof JUNO_TRANSLATIONS {
  const asked = [new URLSearchParams(search).get('lang') ?? '', ...preferred];
  for (const tag of asked) {
    const language = tag.toLowerCase().split('-')[0];
    if (language && language in JUNO_TRANSLATIONS) {
      return language as keyof typeof JUNO_TRANSLATIONS;
    }
  }
  return 'en';
}

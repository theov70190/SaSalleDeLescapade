interface Env {
  MAILTRAP_API_TOKEN?: string;
  MAILTRAP_FROM_EMAIL?: string;
  CONTACT_TO_EMAIL?: string;
}

const eventTypes: Record<string, string> = {
  'repas-famille': 'Repas de famille',
  seminaire: "Séminaire d'entreprise",
  formation: 'Journée de formation',
  cocktail: 'Cocktail / Vin d’honneur',
  autre: 'Autre événement',
};

const formulas: Record<string, string> = {
  'demi-journee': 'Demi-journée',
  journee: 'Journée complète',
  weekend: 'Forfait Week-end',
  'non-defini': 'Pas encore décidé(e)',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength ? text : null;
}

function invalidRequest(): Response {
  return new Response('Demande invalide.', { status: 400 });
}

export async function onRequestPost({
  request,
  env,
}: {
  request: Request;
  env: Env;
}): Promise<Response> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return new Response('Type de contenu invalide.', { status: 415 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalidRequest();
  }
  if (!isRecord(body)) return invalidRequest();

  const prenom = readText(body.prenom, 100);
  const nom = readText(body.nom, 100);
  const email = readText(body.email, 254);
  const telephone = body.telephone === undefined
    ? ''
    : typeof body.telephone === 'string' ? body.telephone.trim() : null;
  const typeEvenement = typeof body.typeEvenement === 'string' ? eventTypes[body.typeEvenement] : undefined;
  const date = readText(body.date, 10);
  const personnes = typeof body.personnes === 'string' || typeof body.personnes === 'number'
    ? Number(body.personnes)
    : NaN;
  const formule = typeof body.formule === 'string' ? formulas[body.formule] : undefined;
  const message = body.message === undefined
    ? ''
    : typeof body.message === 'string' ? body.message.trim() : null;
  const dateObject = date ? new Date(`${date}T00:00:00.000Z`) : null;

  if (
    !prenom ||
    !nom ||
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ||
    telephone === null ||
    telephone.length > 40 ||
    (telephone !== '' && !/^[\d\s+\-().]{8,}$/.test(telephone)) ||
    !typeEvenement ||
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !dateObject ||
    Number.isNaN(dateObject.getTime()) ||
    dateObject.toISOString().slice(0, 10) !== date ||
    !Number.isInteger(personnes) ||
    personnes < 1 ||
    personnes > 60 ||
    !formule ||
    message === null ||
    message.length > 5000 ||
    body.rgpd !== true
  ) {
    return invalidRequest();
  }

  if (!env.MAILTRAP_API_TOKEN || !env.MAILTRAP_FROM_EMAIL || !env.CONTACT_TO_EMAIL) {
    console.error('La configuration Mailtrap de la fonction de contact est incomplète.');
    return new Response('Le service d’envoi n’est pas configuré.', { status: 503 });
  }

  const emailText = [
    'Nouvelle demande de réservation depuis le site.',
    '',
    `Prénom : ${prenom}`,
    `Nom : ${nom}`,
    `E-mail : ${email}`,
    `Téléphone : ${telephone || 'Non renseigné'}`,
    `Type d’événement : ${typeEvenement}`,
    `Date souhaitée : ${date}`,
    `Nombre de personnes : ${personnes}`,
    `Formule : ${formule}`,
    '',
    'Message :',
    message || 'Aucun message complémentaire.',
  ].join('\n');

  try {
    const mailtrapResponse = await fetch('https://send.api.eu.mailtrap.io/api/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.MAILTRAP_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: {
          email: env.MAILTRAP_FROM_EMAIL,
          name: "La Salle de L'Escapade",
        },
        to: [{ email: env.CONTACT_TO_EMAIL }],
        reply_to: { email },
        subject: 'Nouvelle demande de réservation - La Salle de L’Escapade',
        text: emailText,
        category: 'Formulaire de contact',
      }),
    });

    if (!mailtrapResponse.ok) {
      console.error(`Mailtrap a refusé l’envoi (statut ${mailtrapResponse.status}).`);
      return new Response('Échec de l’envoi de l’e-mail.', { status: 502 });
    }
  } catch (error) {
    console.error('Impossible de joindre Mailtrap pour envoyer la demande.', error);
    return new Response('Service d’envoi indisponible.', { status: 502 });
  }

  return new Response(null, { status: 204 });
}

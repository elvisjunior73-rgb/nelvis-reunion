# NELVIS RÉUNION

Un participant pour Google Meet que tu fais tourner toi-même. Il demande à entrer comme un invité, s'annonce, écoute, parle et repart. Tu le commandes par une petite API.

[English version](README.md)

Ce qu'il fait dans l'appel dépend d'une **page web** que tu écris. Pour cette page, le micro est le son de la réunion, et les haut-parleurs sont entendus par tout le monde. Un enregistreur est fourni en exemple.

## Jamais caché

- Il entre sous un nom visible, et l'organisateur décide.
- Il écrit son annonce dans le chat **avant** de pouvoir écouter. Si le chat est fermé, il repart.
- Si l'organisateur ou Google refuse, il s'arrête et le dit.

Enregistrer des personnes demande leur accord dans beaucoup de pays. L'annonce aide, mais c'est à toi de demander.

## Installer

Il faut Docker et 2 Go de mémoire par réunion.

```sh
git clone https://github.com/elvisjunior73-rgb/nelvis-reunion && cd nelvis-reunion && ./install.sh
```

L'exemple d'appel et la liste des routes sont dans la [version anglaise](README.md).

## Limites

- Google Meet seulement, son seulement, sans transcription.
- Google change ses pages et peut refuser un invité automatique.
- Les essais utilisent une fausse réunion, avec de vrais navigateurs et du vrai son. Ils ne prouvent pas que la page actuelle de Google Meet convient encore.

Vexa et Attendee sont des projets plus complets : regarde-les aussi.

Licence [AGPL-3.0](LICENSE). [Gratuit et payant](COMMERCIAL.md).

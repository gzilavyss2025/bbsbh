// bio.team carries `parentOrgId` only for a minor-league club (api/person/identity.js).
// ponytail: a big leaguer on a rehab stint reads as minor here; the live tab pins him to MLB.
// No club at all (a free agent or retired player, rosteredBio): the majors only if he debuted.
export const inMajors = (bio) => (bio.team ? !bio.team.parentOrgId : Boolean(bio.debut))

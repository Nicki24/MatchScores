/**
 * Liste COMPLÈTE des eventBetTypes d'un match bet261 (noms, issues et contextes réels du relevé 20/12,
 * cotes réduites). Contient tous les marchés-pièges : mi-temps, HT/FT, combinés, équipe, FTTS…
 */
const items = (pairs: [string, number][]) => pairs.map(([shortName, odds]) => ({ shortName, odds }));
const ou = (name: string, line: string, over: number, under: number) => ({ name, betTypeContext: JSON.stringify({ total: line }), eventBetTypeItems: items([[`> ${line}`, over], [`< ${line}`, under]]) });

export const REAL_BET_TYPES = (o: [number, number, number] = [3.69, 3.61, 1.95]) => [
  { name: "1X2", eventBetTypeItems: items([["1", o[0]], ["X", o[1]], ["2", o[2]]]) },
  { name: "Mi-tps 1X2", eventBetTypeItems: items([["1", 4.4], ["X", 2.05], ["2", 2.6]]) },
  { name: "Double Chance", eventBetTypeItems: items([["1X", 1.79], ["X2", 1.24], ["12", 1.25]]) },
  { name: "Mi-tps DC", eventBetTypeItems: items([["1X", 1.4], ["X2", 1.1], ["12", 1.6]]) },
  { name: "Score exact", eventBetTypeItems: items([["0-0", 14.6], ["0-1", 9.1], ["1-0", 13.2], ["1-1", 7.9], ["2-1", 12.5], ["1-2", 8.8]]) },
  { name: "Mi-tps CS", eventBetTypeItems: items([["0-0", 3.1], ["0-1", 4.2], ["1-0", 5.5], ["1-1", 7.2]]) },
  ou("+/-", "0.5", 1.01, 14.34),
  ou("+/-", "1.5", 1.19, 4.5),
  ou("+/-", "2.5", 1.71, 2.1),
  ou("+/-", "3.5", 3.18, 1.34),
  { name: "HT/FT", eventBetTypeItems: items([["1/1", 6.1], ["1/X", 15], ["1/2", 30], ["X/1", 9], ["X/X", 6.2], ["X/2", 4.6], ["2/1", 40], ["2/X", 16], ["2/2", 3.1]]) },
  { name: "Total de buts", eventBetTypeItems: items([["0", 14], ["1", 5.6], ["2", 3.9], ["3", 4.2], ["4", 6.5], ["5", 12], ["6", 21]]) },
  { name: "G/NG", eventBetTypeItems: items([["Oui", 1.65], ["Non", 2.21]]) },
  { name: "Les deux équipes marquent / 1ère mi temps", eventBetTypeItems: items([["Oui", 4.9], ["Non", 1.15]]) },
  { ...ou("1X2 & Total", "2.5", 0, 0), eventBetTypeItems: items([["1 / > 2.5", 6.4], ["X / > 2.5", 13], ["2 / > 2.5", 3.2], ["1 / < 2.5", 7.1], ["X / < 2.5", 4.4], ["2 / < 2.5", 4.0]]) },
  { name: "1X2 & G/NG", eventBetTypeItems: items([["1 gagne et les deux équipes marquent", 6.5], ["1 gagne et seulement  1  marque", 11], ["X et les deux équipes marquent", 5.2], ["X et aucun but", 14], ["2 gagne et les deux équipes marquent", 4.9], ["2 gagne et seulement 2 marque", 3.6]]) },
  ou("Total equipe domicile", "2.5", 6.0, 1.1),
  ou("Total equipe extérieur", "2.5", 3.4, 1.3),
  { name: "G/NG equipe domicile", eventBetTypeItems: items([["Oui", 1.5], ["Non", 2.5]]) },
  { name: "Pair/Impair", eventBetTypeItems: items([["Impair", 1.9], ["Pair", 1.9]]) },
  { name: "Minute du premier but", eventBetTypeItems: items([["1-15", 4.1], ["16-30", 4.6], ["31-45", 5.4], ["46-60", 6.3], ["61-75", 7.5], ["76-90", 9.4], ["Pas de but", 14]]) },
  { name: "FTTS", eventBetTypeItems: items([["1", 2.2], ["2", 1.6], ["Pas de but", 14]]) },
  { name: "Multi-Buts", eventBetTypeItems: items([["Le total de buts est de 0, 1 ou 2", 2.1], ["Le total de buts est de 1, 2 ou 3", 1.6], ["Le total de buts est de 2, 3 ou 4", 1.7], ["Le total de buts est supérieur à 4", 5.5]]) },
  { name: "2ème mi-tps - CS", eventBetTypeItems: items([["0-0", 3.0], ["0-1", 4.0], ["1-0", 5.0], ["1-1", 8.0]]) },
];

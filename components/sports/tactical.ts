export interface TacticalPlayer {
  num: number;
  name: string;
  pos: 'GK' | 'DF' | 'MF' | 'FW';
  x: number;
  y: number;
}

export interface TeamTactics {
  teamName: string;
  formation: string;
  manager: string;
  startingXI: TacticalPlayer[];
  substitutes: string[];
}

const KNOWN_TACTICAL_ROSTERS: Record<string, {
  formation: string;
  manager: string;
  players: { num: number; name: string; pos: 'GK' | 'DF' | 'MF' | 'FW' }[];
  subs: string[];
}> = {
  'real madrid': {
    formation: '4-3-3',
    manager: 'Carlo Ancelotti',
    players: [
      { num: 1, name: 'Courtois', pos: 'GK' },
      { num: 17, name: 'Lucas V.', pos: 'DF' },
      { num: 3, name: 'Militão', pos: 'DF' },
      { num: 22, name: 'Rüdiger', pos: 'DF' },
      { num: 23, name: 'Mendy', pos: 'DF' },
      { num: 8, name: 'Valverde', pos: 'MF' },
      { num: 14, name: 'Tchouaméni', pos: 'MF' },
      { num: 5, name: 'Bellingham', pos: 'MF' },
      { num: 11, name: 'Rodrygo', pos: 'FW' },
      { num: 9, name: 'Mbappé', pos: 'FW' },
      { num: 7, name: 'Vinícius Jr', pos: 'FW' }
    ],
    subs: ['Lunin (GK)', 'Modrić', 'Camavinga', 'Brahim Díaz', 'Endrick', 'Arda Güler', 'Fran García']
  },
  'barcelona': {
    formation: '4-2-3-1',
    manager: 'Hansi Flick',
    players: [
      { num: 1, name: 'Ter Stegen', pos: 'GK' },
      { num: 23, name: 'Koundé', pos: 'DF' },
      { num: 2, name: 'Cubarsí', pos: 'DF' },
      { num: 5, name: 'Iñigo M.', pos: 'DF' },
      { num: 3, name: 'Balde', pos: 'DF' },
      { num: 17, name: 'Casadó', pos: 'MF' },
      { num: 8, name: 'Pedri', pos: 'MF' },
      { num: 19, name: 'Lamine Yamal', pos: 'FW' },
      { num: 20, name: 'Dani Olmo', pos: 'MF' },
      { num: 11, name: 'Raphinha', pos: 'FW' },
      { num: 9, name: 'Lewandowski', pos: 'FW' }
    ],
    subs: ['Iñaki Peña (GK)', 'Gavi', 'Frenkie de Jong', 'Fermín López', 'Ferran Torres', 'Pau Víctor', 'Ronald Araújo']
  },
  'manchester city': {
    formation: '4-1-4-1',
    manager: 'Pep Guardiola',
    players: [
      { num: 31, name: 'Ederson', pos: 'GK' },
      { num: 82, name: 'Rico Lewis', pos: 'DF' },
      { num: 25, name: 'Akanji', pos: 'DF' },
      { num: 3, name: 'Rúben Dias', pos: 'DF' },
      { num: 24, name: 'Gvardiol', pos: 'DF' },
      { num: 16, name: 'Rodri', pos: 'MF' },
      { num: 20, name: 'Bernardo', pos: 'MF' },
      { num: 17, name: 'De Bruyne', pos: 'MF' },
      { num: 47, name: 'Foden', pos: 'MF' },
      { num: 11, name: 'Doku', pos: 'FW' },
      { num: 9, name: 'Haaland', pos: 'FW' }
    ],
    subs: ['Ortega (GK)', 'John Stones', 'Kovačić', 'Gündoğan', 'Jack Grealish', 'Savinho', 'Nathan Aké']
  },
  'arsenal': {
    formation: '4-3-3',
    manager: 'Mikel Arteta',
    players: [
      { num: 22, name: 'Raya', pos: 'GK' },
      { num: 4, name: 'White', pos: 'DF' },
      { num: 2, name: 'Saliba', pos: 'DF' },
      { num: 6, name: 'Gabriel', pos: 'DF' },
      { num: 12, name: 'Timber', pos: 'DF' },
      { num: 41, name: 'Rice', pos: 'MF' },
      { num: 5, name: 'Partey', pos: 'MF' },
      { num: 8, name: 'Ødegaard', pos: 'MF' },
      { num: 7, name: 'Saka', pos: 'FW' },
      { num: 29, name: 'Havertz', pos: 'FW' },
      { num: 11, name: 'Martinelli', pos: 'FW' }
    ],
    subs: ['Neto (GK)', 'Calafiori', 'Zinchenko', 'Mikel Merino', 'Jorginho', 'Trossard', 'Sterling']
  },
  'liverpool': {
    formation: '4-2-3-1',
    manager: 'Arne Slot',
    players: [
      { num: 1, name: 'Alisson', pos: 'GK' },
      { num: 66, name: 'Alexander-Arnold', pos: 'DF' },
      { num: 5, name: 'Konaté', pos: 'DF' },
      { num: 4, name: 'Van Dijk', pos: 'DF' },
      { num: 26, name: 'Robertson', pos: 'DF' },
      { num: 38, name: 'Gravenberch', pos: 'MF' },
      { num: 10, name: 'Mac Allister', pos: 'MF' },
      { num: 11, name: 'Salah', pos: 'FW' },
      { num: 8, name: 'Szoboszlai', pos: 'MF' },
      { num: 7, name: 'Luis Díaz', pos: 'FW' },
      { num: 9, name: 'Darwin Núñez', pos: 'FW' }
    ],
    subs: ['Kelleher (GK)', 'Joe Gomez', 'Quansah', 'Wataru Endō', 'Curtis Jones', 'Cody Gakpo', 'Chiesa']
  },
  'paris saint-germain': {
    formation: '4-3-3',
    manager: 'Luis Enrique',
    players: [
      { num: 1, name: 'Donnarumma', pos: 'GK' },
      { num: 2, name: 'Hakimi', pos: 'DF' },
      { num: 5, name: 'Marquinhos', pos: 'DF' },
      { num: 51, name: 'Pacho', pos: 'DF' },
      { num: 25, name: 'Nuno Mendes', pos: 'DF' },
      { num: 33, name: 'Zaïre-Emery', pos: 'MF' },
      { num: 17, name: 'Vitinha', pos: 'MF' },
      { num: 87, name: 'João Neves', pos: 'MF' },
      { num: 10, name: 'Dembélé', pos: 'FW' },
      { num: 19, name: 'Kang-in Lee', pos: 'FW' },
      { num: 29, name: 'Barcola', pos: 'FW' }
    ],
    subs: ['Safonov (GK)', 'Beraldo', 'Hernandez', 'Fabián Ruiz', 'Asensio', 'Kolo Muani', 'Doué']
  },
  'psg': {
    formation: '4-3-3',
    manager: 'Luis Enrique',
    players: [
      { num: 1, name: 'Donnarumma', pos: 'GK' },
      { num: 2, name: 'Hakimi', pos: 'DF' },
      { num: 5, name: 'Marquinhos', pos: 'DF' },
      { num: 51, name: 'Pacho', pos: 'DF' },
      { num: 25, name: 'Nuno Mendes', pos: 'DF' },
      { num: 33, name: 'Zaïre-Emery', pos: 'MF' },
      { num: 17, name: 'Vitinha', pos: 'MF' },
      { num: 87, name: 'João Neves', pos: 'MF' },
      { num: 10, name: 'Dembélé', pos: 'FW' },
      { num: 19, name: 'Kang-in Lee', pos: 'FW' },
      { num: 29, name: 'Barcola', pos: 'FW' }
    ],
    subs: ['Safonov (GK)', 'Beraldo', 'Hernandez', 'Fabián Ruiz', 'Asensio', 'Kolo Muani', 'Doué']
  },
  'bayern munich': {
    formation: '4-2-3-1',
    manager: 'Vincent Kompany',
    players: [
      { num: 1, name: 'Neuer', pos: 'GK' },
      { num: 27, name: 'Laimer', pos: 'DF' },
      { num: 2, name: 'Upamecano', pos: 'DF' },
      { num: 3, name: 'Kim Min-jae', pos: 'DF' },
      { num: 19, name: 'Davies', pos: 'DF' },
      { num: 6, name: 'Kimmich', pos: 'MF' },
      { num: 45, name: 'Pavlović', pos: 'MF' },
      { num: 17, name: 'Olise', pos: 'FW' },
      { num: 42, name: 'Musiala', pos: 'MF' },
      { num: 7, name: 'Gnabry', pos: 'FW' },
      { num: 9, name: 'Kane', pos: 'FW' }
    ],
    subs: ['Ulreich (GK)', 'Eric Dier', 'Guerreiro', 'Palhinha', 'Sané', 'Coman', 'Thomas Müller']
  },
  'inter': {
    formation: '3-5-2',
    manager: 'Simone Inzaghi',
    players: [
      { num: 1, name: 'Sommer', pos: 'GK' },
      { num: 28, name: 'Pavard', pos: 'DF' },
      { num: 15, name: 'Acerbi', pos: 'DF' },
      { num: 95, name: 'Bastoni', pos: 'DF' },
      { num: 2, name: 'Dumfries', pos: 'MF' },
      { num: 23, name: 'Barella', pos: 'MF' },
      { num: 20, name: 'Çalhanoğlu', pos: 'MF' },
      { num: 22, name: 'Mkhitaryan', pos: 'MF' },
      { num: 32, name: 'Dimarco', pos: 'MF' },
      { num: 9, name: 'Thuram', pos: 'FW' },
      { num: 10, name: 'Lautaro', pos: 'FW' }
    ],
    subs: ['Josep Martínez (GK)', 'De Vrij', 'Bisseck', 'Darmian', 'Frattesi', 'Zieliński', 'Taremi']
  }
};

export const getTacticalCoordinates = (formation: string, index: number): { x: number; y: number } => {
  if (index === 0) return { x: 50, y: 88 };
  if (formation === '4-3-3') {
    const coords = [
      { x: 50, y: 88 },
      { x: 15, y: 70 }, { x: 38, y: 73 }, { x: 62, y: 73 }, { x: 85, y: 70 },
      { x: 28, y: 48 }, { x: 50, y: 54 }, { x: 72, y: 48 },
      { x: 18, y: 22 }, { x: 50, y: 16 }, { x: 82, y: 22 }
    ];
    return coords[index] || { x: 50, y: 50 };
  }
  if (formation === '3-5-2') {
    const coords = [
      { x: 50, y: 88 },
      { x: 24, y: 72 }, { x: 50, y: 75 }, { x: 76, y: 72 },
      { x: 14, y: 50 }, { x: 32, y: 52 }, { x: 50, y: 46 }, { x: 68, y: 52 }, { x: 86, y: 50 },
      { x: 36, y: 18 }, { x: 64, y: 18 }
    ];
    return coords[index] || { x: 50, y: 50 };
  }
  const coords = [
    { x: 50, y: 88 },
    { x: 15, y: 70 }, { x: 38, y: 73 }, { x: 62, y: 73 }, { x: 85, y: 70 },
    { x: 35, y: 54 }, { x: 65, y: 54 },
    { x: 20, y: 34 }, { x: 50, y: 30 }, { x: 80, y: 34 },
    { x: 50, y: 16 }
  ];
  return coords[index] || { x: 50, y: 50 };
};

export const getTeamTactics = (teamName: string): TeamTactics => {
  const norm = teamName.trim().toLowerCase();
  const matchedKey = Object.keys(KNOWN_TACTICAL_ROSTERS).find(k => norm.includes(k) || k.includes(norm));

  if (matchedKey) {
    const data = KNOWN_TACTICAL_ROSTERS[matchedKey];
    return {
      teamName,
      formation: data.formation,
      manager: data.manager,
      startingXI: data.players.map((p, idx) => ({
        ...p,
        ...getTacticalCoordinates(data.formation, idx)
      })),
      substitutes: data.subs
    };
  }

  let hash = 0;
  for (let i = 0; i < norm.length; i++) hash = norm.charCodeAt(i) + ((hash << 5) - hash);
  const formations = ['4-3-3', '4-2-3-1', '3-5-2'];
  const formation = formations[Math.abs(hash) % formations.length];
  const genericSurnames = ['Silva', 'Santos', 'Costa', 'Gómez', 'Fernández', 'Müller', 'Schmidt', 'Diallo', 'Traoré', 'Jones', 'Davies', 'Martins', 'Alvarez', 'Torres', 'Moreno'];

  const players: { num: number; name: string; pos: 'GK' | 'DF' | 'MF' | 'FW' }[] = [
    { num: 1, name: 'Keeper', pos: 'GK' },
    { num: 2, name: genericSurnames[(Math.abs(hash) + 1) % genericSurnames.length], pos: 'DF' },
    { num: 4, name: genericSurnames[(Math.abs(hash) + 2) % genericSurnames.length], pos: 'DF' },
    { num: 5, name: genericSurnames[(Math.abs(hash) + 3) % genericSurnames.length], pos: 'DF' },
    { num: 3, name: genericSurnames[(Math.abs(hash) + 4) % genericSurnames.length], pos: 'DF' },
    { num: 6, name: genericSurnames[(Math.abs(hash) + 5) % genericSurnames.length], pos: 'MF' },
    { num: 8, name: genericSurnames[(Math.abs(hash) + 6) % genericSurnames.length], pos: 'MF' },
    { num: 10, name: genericSurnames[(Math.abs(hash) + 7) % genericSurnames.length], pos: 'MF' },
    { num: 7, name: genericSurnames[(Math.abs(hash) + 8) % genericSurnames.length], pos: 'FW' },
    { num: 9, name: genericSurnames[(Math.abs(hash) + 9) % genericSurnames.length], pos: 'FW' },
    { num: 11, name: genericSurnames[(Math.abs(hash) + 10) % genericSurnames.length], pos: 'FW' },
  ];

  return {
    teamName,
    formation,
    manager: 'Head Coach',
    startingXI: players.map((p, idx) => ({
      ...p,
      ...getTacticalCoordinates(formation, idx)
    })),
    substitutes: ['Reserve GK (13)', 'Defender (15)', 'Midfielder (18)', 'Winger (21)', 'Striker (22)']
  };
};

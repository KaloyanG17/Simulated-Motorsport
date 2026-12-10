// Fictional teams, keyed by the car colour the simulation uses.
// `hex` is the UI colour, tuned to read well on navy while matching the 3D car.
export const TEAMS = {
  red: { name: 'Scarlet GP', code: 'SCA', hex: '#ff3b4e' },
  blue: { name: 'Cobalt Racing', code: 'COB', hex: '#4c6bff' },
  yellow: { name: 'Solaris', code: 'SOL', hex: '#ffd21f' },
  lightblue: { name: 'Azure Motorsport', code: 'AZU', hex: '#8fd3ff' },
  green: { name: 'Verdant', code: 'VRD', hex: '#1fc25a' },
  purple: { name: 'Nebula', code: 'NEB', hex: '#b066ff' },
  cyan: { name: 'Tidewater', code: 'TDW', hex: '#00e1f0' },
  orange: { name: 'Ember', code: 'EMB', hex: '#ff9a1f' },
  pink: { name: 'Rosa Racing', code: 'ROS', hex: '#ff9ccf' },
  brown: { name: 'Bronze Works', code: 'BRZ', hex: '#c8603f' },
};

export const TRACK_NAMES = {
  path1: 'Circuit 01',
  path2: 'Circuit 02',
  path3: 'Circuit 03',
  path4: 'Circuit 04',
};

export const team = (key) => TEAMS[key] || { name: key, code: key.slice(0, 3).toUpperCase(), hex: '#ffffff' };

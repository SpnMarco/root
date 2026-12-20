export interface Theme { bg: string; fg: string; accent: string; ansi: { red: string; green: string; amber: string; blue: string; cyan: string; dim: string } }

/** Terminal colour schemes. Every pair keeps text readable on its background. */
export const THEME_DATA: Record<string, Theme> = {
  dark: { bg: '#12151c', fg: '#d5dae3', accent: '#5aa9ff', ansi: { red: '#ff6b70', green: '#62d196', amber: '#f2b65a', blue: '#6fb1ff', cyan: '#5fd4e0', dim: '#8791a3' } },
  green: { bg: '#07100a', fg: '#7be08f', accent: '#4fd06a', ansi: { red: '#ff8a70', green: '#b4ffbf', amber: '#e2d66a', blue: '#66d6a0', cyan: '#a0f0c8', dim: '#4f9a60' } },
  amber: { bg: '#140e05', fg: '#f0b35a', accent: '#ffb84d', ansi: { red: '#ff7a5c', green: '#ffd98f', amber: '#fff0c2', blue: '#e6a04a', cyan: '#ffcc80', dim: '#a97a3a' } },
  contrast: { bg: '#000000', fg: '#ffffff', accent: '#56b4e9', ansi: { red: '#ff8c42', green: '#f0e442', amber: '#ffd166', blue: '#56b4e9', cyan: '#8be9fd', dim: '#b8b8b8' } },
};
export const THEMES = Object.keys(THEME_DATA);

import { icons } from 'lucide-react';

export const allIconChoices = Object.fromEntries(
  Object.entries(icons).map(([name, glyph]) => [
    name
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
      .toLowerCase(),
    glyph,
  ]),
);

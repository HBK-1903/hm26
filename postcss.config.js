import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

// Most existing interface labels use Tailwind's arbitrary pixel font sizes.
// Convert only those font-size utilities to rem so the comfort text-size
// setting also affects labels without rewriting the bespoke cinematic CSS.
const scalableUtilityText = {
  postcssPlugin: 'hm26-scalable-utility-text',
  Declaration(declaration) {
    if (declaration.prop !== 'font-size' || !declaration.parent?.selector?.includes('text-\\[')) return;
    const match = /^(\d+(?:\.\d+)?)px$/.exec(declaration.value);
    if (match) declaration.value = `${Number(match[1]) / 16}rem`;
  },
};

export default { plugins: [tailwindcss(), scalableUtilityText, autoprefixer()] };

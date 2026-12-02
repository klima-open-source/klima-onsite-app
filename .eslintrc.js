module.exports = {
  root: true,
  extends: '@react-native',
  overrides: [
    {
      // La asistencia llegó con estos avisos como errores; mover el código no
      // los arregla y tocarlo cambiaría su comportamiento (p. ej. cuándo corren
      // los efectos). El código nuevo los mantiene como error.
      files: ['src/facial/**', '__tests__/facial/**', 'scripts/probe-branch-list.js'],
      rules: {
        '@typescript-eslint/no-unused-vars': 'warn',
        'react-hooks/exhaustive-deps': 'warn',
        'no-new-func': 'warn',
      },
    },
    {
      // El dominio compartido de Klima nombra tipos de navegador; el código
      // nativo no los lee: pasa por los adaptadores de plataforma.
      files: [
        'src/shell/**',
        'src/onsite/**',
        'src/platform/**',
        'src/ui/**',
        'src/day/**',
      ],
      rules: {
        'no-restricted-globals': [
          'error',
          ...['window', 'navigator', 'crypto', 'TextEncoder'].map(name => ({
            name,
            message:
              'No existe en Hermes: usa los adaptadores de src/platform en vez de leerlo directo.',
          })),
        ],
      },
    },
  ],
};

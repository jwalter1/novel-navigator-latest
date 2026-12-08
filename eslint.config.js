import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'importer/**/*']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];

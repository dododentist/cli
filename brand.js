/* Copyright 2025 DodoDentist LLC */

// How the page the browser lands on after `dododentist login` names this
// product. `colorPrimary` is `@dododentist/shared/colorPrimary`, copied
// because a published CLI cannot depend on that private package;
// shell/__tests__/cliCallbackBrandFleet.test.js keeps the two in step.
export default { productName: 'DodoDentist', colorPrimary: '#386FA4' }

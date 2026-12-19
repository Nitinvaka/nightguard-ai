# Maintenance target · Order processing

This small, local TypeScript application uses synthetic orders. It has no checkout, payments, network calls or credentials. From the monorepo root run `npm run target` to process a sample batch and `npm run test:target` to check behavior. The normal `npm run check` includes these tests.

The importer accepts one to three decimal digits for quantity, including zero padding. Quantities must be positive. Prices and totals must be nonnegative safe integers in cents. Reject each invalid order independently.

## Maintenance exercise

Tirion's shipping module charges 499 cents domestically below the free threshold (5000 cents for standard, 2500 for plus). International shipping costs 1599 cents regardless of tier. Only domestic, in-stock, nonhazardous goods qualify for expedited shipping. Two explicit boolean branches are intentional refactoring examples. S1126 was absent from the active profile, so do not count them as detected findings without scan evidence.

The quantity parser intentionally uses global parseInt after validating the entire input. This is a candidate for typescript:S7773. A repair must preserve decimal interpretation, validation and overflow checks. The SonarQube project profile listed the rule as active on December 17. Only an actual scan can confirm the finding.

Keep edits within src/. Tests, sample inputs and configuration are outside the automated edit boundary. A passing fixture suite does not authorize an automatic merge.

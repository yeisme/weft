import { expect, it } from 'vitest'
import cases from '../../../../internal/playbook/testdata/prompt_render_cases.json'
import { renderPromptTemplate, templateFields } from './promptTemplate'

it.each(cases)('$case', ({ body, variables, negative, values, result }) => {
  expect(
    renderPromptTemplate(
      { template_body: body, variables: variables ?? templateFields(body), negative_constraints: negative },
      Object.fromEntries(Object.entries(values ?? {}).map(([key, value]) => [key, value ?? ''])),
    ),
  ).toBe(result)
})

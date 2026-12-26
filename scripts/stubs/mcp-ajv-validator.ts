import type { JsonSchemaType, JsonSchemaValidator, jsonSchemaValidator } from '@modelcontextprotocol/sdk/validation';

const DISABLED_MESSAGE = 'MCP elicitation schema validation is not enabled in Mingyu';

export class AjvJsonSchemaValidator implements jsonSchemaValidator {
  getValidator<T>(_schema: JsonSchemaType): JsonSchemaValidator<T> {
    return (_input: unknown) => {
      throw new Error(DISABLED_MESSAGE);
    };
  }
}

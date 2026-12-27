import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, writeFileSync } from "node:fs";
import { ForgedSectionSchema } from "@siteforge/contracts";
import { ForgedSection } from "../../../packages/storefront-ui/src/ForgedSection";

const section = ForgedSectionSchema.parse(JSON.parse(readFileSync(process.argv[2], "utf8")));
const markup = renderToStaticMarkup(<ForgedSection section={section} locale={process.argv[4]} />);
writeFileSync(process.argv[3], '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{font-family:Arial,sans-serif;margin:0}</style></head><body>' + markup + '</body></html>');

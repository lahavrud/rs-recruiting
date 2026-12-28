import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusFirstError } from "@/utils/focusFirstError";

function mount(html: string) {
  document.body.innerHTML = html;
}

describe("focusFirstError", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("focuses the control of the first invalid field in the given order", () => {
    mount(`
      <div data-field="email"><input id="email"></div>
      <div data-field="name"><input id="name"></div>`);
    focusFirstError({ email: "bad", name: "missing" }, ["name", "email"]);
    expect(document.activeElement?.id).toBe("name");
  });

  it("does nothing when no listed field has an error", () => {
    mount(`<div data-field="name"><input id="name"></div>`);
    focusFirstError({ name: "" }, ["name"]);
    expect(document.activeElement).toBe(document.body);
  });

  it("falls back to an element whose id is the key (fields built without a wrapper)", () => {
    mount(`<label for="location">x</label><input id="location">`);
    focusFirstError({ location: "too long" }, ["location"]);
    expect(document.activeElement?.id).toBe("location");
  });

  it("prefers a data-error-focus element, and skips a hidden stand-in input", () => {
    mount(`
      <div data-field="resume">
        <button type="button" data-error-focus>upload</button>
        <input type="file" id="resume" tabindex="-1" aria-hidden="true">
      </div>`);
    focusFirstError({ resume: "required" }, ["resume"]);
    expect(document.activeElement?.tagName).toBe("BUTTON");
  });

  it("skips a tabindex=-1 input for the next real control", () => {
    mount(`
      <div data-field="logo">
        <input type="file" tabindex="-1" aria-hidden="true">
        <input type="text" id="real">
      </div>`);
    focusFirstError({ logo: "required" }, ["logo"]);
    expect(document.activeElement?.id).toBe("real");
  });
});

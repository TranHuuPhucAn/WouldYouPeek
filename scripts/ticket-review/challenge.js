// Installed before app scripts in hosted-style review contexts only.
window.turnstile = {
  render(container, options) {
    if (options.sitekey !== "review-only") throw Error("Unexpected review site key");
    const widget = document.createElement("fieldset");
    const label = document.createElement("legend");
    label.textContent = "Simulated security check";
    widget.append(label);
    for (const choice of ["Pass", "Fail"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = choice;
      button.onclick = () => {
        widget.disabled = true;
        if (choice === "Pass") options.callback("local-review");
        else options["error-callback"]();
      };
      widget.append(button);
    }
    container.append(widget);
    return widget;
  },
  remove(widget) {
    widget.remove();
  },
};

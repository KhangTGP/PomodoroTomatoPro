let timerId = null;

self.onmessage = (e) => {
  const { type, endAt } = e.data;

  if (type === "START") {
    clearInterval(timerId);
    timerId = setInterval(() => {
      const remain = endAt - Date.now();
      if (remain <= 0) {
        clearInterval(timerId);
        timerId = null;
        self.postMessage({ type: "DONE" });
      } else {
        self.postMessage({ type: "TICK", remain });
      }
    }, 250);
  } else if (type === "STOP") {
    clearInterval(timerId);
    timerId = null;
  }
};
// This file is what an AI coding agent wrote in one pass.
// Every line looks reasonable. One of these packages does not exist.
const express = require('express');
const { chunk } = require('lodahs');

const app = express();
const rows = [1, 2, 3, 4, 5, 6];

app.get('/', (req, res) => {
  res.json(chunk(rows, 2));
});

app.listen(3000, () => {
  console.log('listening on http://localhost:3000');
});

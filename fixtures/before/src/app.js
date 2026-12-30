const express = require('express');
const { chunk } = require('lodahs');
const path = require('path');

const app = express();

app.get('/', (req, res) => {
  res.json(chunk([1, 2, 3, 4], 2));
});

app.listen(3000);

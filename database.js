const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'gearbox_sim.db');

let db;
let lastInsertId = 0;

async function initDatabase() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_FILE)) {
    const fileBuffer = fs.readFileSync(DB_FILE);
    db = new SQL.Database(fileBuffer);
    migrateDatabase();
  } else {
    db = new SQL.Database();
    createTables();
  }

  updateLastInsertId();
  console.log('Database initialized successfully');
}

function createTables() {
  db.run(`
    CREATE TABLE operating_conditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      rotation_speed REAL NOT NULL,
      torque REAL NOT NULL,
      oil_viscosity REAL NOT NULL,
      oil_temperature REAL NOT NULL,
      rms_roughness REAL NOT NULL,
      duration REAL DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE wear_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      condition_id INTEGER NOT NULL,
      snapshot_timestamp TEXT NOT NULL,
      sim_time REAL NOT NULL,
      gear_position INTEGER NOT NULL,
      wear_depth REAL NOT NULL,
      wear_rate REAL NOT NULL,
      film_pressure REAL NOT NULL,
      film_thickness REAL NOT NULL,
      lambda_ratio REAL NOT NULL,
      lubrication_regime TEXT NOT NULL,
      efficiency REAL NOT NULL,
      FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
    )
  `);

  db.run(`
    CREATE TABLE wear_profile_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      condition_id INTEGER NOT NULL,
      snapshot_timestamp TEXT NOT NULL,
      sim_time REAL NOT NULL,
      max_depth REAL NOT NULL,
      avg_depth REAL NOT NULL,
      std_dev REAL NOT NULL,
      skewness REAL NOT NULL,
      kurtosis REAL NOT NULL,
      wear_rate REAL NOT NULL,
      accumulated_cycles REAL NOT NULL,
      avg_lambda REAL NOT NULL,
      avg_film_thickness REAL NOT NULL,
      dominant_regime TEXT NOT NULL,
      regime_distribution TEXT NOT NULL,
      efficiency REAL NOT NULL,
      wear_history_json TEXT,
      FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
    )
  `);

  db.run(`
    CREATE TABLE life_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      condition_id INTEGER NOT NULL,
      prediction_timestamp TEXT NOT NULL,
      predicted_life_hours REAL NOT NULL,
      confidence REAL NOT NULL,
      wear_rate_trend REAL NOT NULL,
      critical_wear_depth REAL NOT NULL,
      prediction_method TEXT NOT NULL,
      FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
    )
  `);
}

function migrateDatabase() {
  try {
    const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='wear_profile_snapshots'");
    if (tables.length === 0 || tables[0].values.length === 0) {
      db.run(`
        CREATE TABLE wear_profile_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          condition_id INTEGER NOT NULL,
          snapshot_timestamp TEXT NOT NULL,
          sim_time REAL NOT NULL,
          max_depth REAL NOT NULL,
          avg_depth REAL NOT NULL,
          std_dev REAL NOT NULL,
          skewness REAL NOT NULL,
          kurtosis REAL NOT NULL,
          wear_rate REAL NOT NULL,
          accumulated_cycles REAL NOT NULL,
          avg_lambda REAL NOT NULL,
          avg_film_thickness REAL NOT NULL,
          dominant_regime TEXT NOT NULL,
          regime_distribution TEXT NOT NULL,
          efficiency REAL NOT NULL,
          wear_history_json TEXT,
          FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
        )
      `);
      console.log('Created wear_profile_snapshots table');
    }

    const lifeTables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='life_predictions'");
    if (lifeTables.length === 0 || lifeTables[0].values.length === 0) {
      db.run(`
        CREATE TABLE life_predictions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          condition_id INTEGER NOT NULL,
          prediction_timestamp TEXT NOT NULL,
          predicted_life_hours REAL NOT NULL,
          confidence REAL NOT NULL,
          wear_rate_trend REAL NOT NULL,
          critical_wear_depth REAL NOT NULL,
          prediction_method TEXT NOT NULL,
          FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
        )
      `);
      console.log('Created life_predictions table');
    }

    const cols = db.exec("PRAGMA table_info(operating_conditions)");
    const colNames = cols[0] ? cols[0].values.map(c => c[1]) : [];
    if (!colNames.includes('rms_roughness')) {
      db.run("ALTER TABLE operating_conditions ADD COLUMN rms_roughness REAL DEFAULT 0.8");
      console.log('Added rms_roughness column');
    }
    if (!colNames.includes('duration')) {
      db.run("ALTER TABLE operating_conditions ADD COLUMN duration REAL DEFAULT 0");
      console.log('Added duration column');
    }

    const wearCols = db.exec("PRAGMA table_info(wear_snapshots)");
    const wearColNames = wearCols[0] ? wearCols[0].values.map(c => c[1]) : [];
    if (!wearColNames.includes('wear_rate')) {
      db.run("ALTER TABLE wear_snapshots ADD COLUMN wear_rate REAL DEFAULT 0");
      console.log('Added wear_rate column');
    }
    if (!wearColNames.includes('lambda_ratio')) {
      db.run("ALTER TABLE wear_snapshots ADD COLUMN lambda_ratio REAL DEFAULT 0");
      console.log('Added lambda_ratio column');
    }
    if (!wearColNames.includes('lubrication_regime')) {
      db.run("ALTER TABLE wear_snapshots ADD COLUMN lubrication_regime TEXT DEFAULT 'mixed'");
      console.log('Added lubrication_regime column');
    }

    saveDatabase();
  } catch (e) {
    console.warn('Migration warning:', e.message);
  }
}

function updateLastInsertId() {
  try {
    const result = db.exec('SELECT COALESCE(MAX(id), 0) as max_id FROM operating_conditions');
    if (result[0] && result[0].values[0]) {
      lastInsertId = result[0].values[0][0];
    }
  } catch (e) {
    lastInsertId = 0;
  }
}

function saveDatabase() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_FILE, buffer);
}

function insertOperatingCondition(speed, torque, viscosity, temperature, rmsRoughness) {
  const timestamp = new Date().toISOString();
  db.run(
    'INSERT INTO operating_conditions (timestamp, rotation_speed, torque, oil_viscosity, oil_temperature, rms_roughness, duration) VALUES (?, ?, ?, ?, ?, ?, 0)',
    [timestamp, speed, torque, viscosity, temperature, rmsRoughness]
  );
  lastInsertId++;
  saveDatabase();
  return lastInsertId;
}

function insertWearSnapshot(conditionId, simTime, gearPosition, wearDepth, wearRate, filmPressure, filmThickness, lambdaRatio, lubricationRegime, efficiency) {
  const timestamp = new Date().toISOString();
  db.run(
    `INSERT INTO wear_snapshots (condition_id, snapshot_timestamp, sim_time, gear_position, wear_depth, wear_rate, film_pressure, film_thickness, lambda_ratio, lubrication_regime, efficiency) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [conditionId, timestamp, simTime, gearPosition, wearDepth, wearRate, filmPressure, filmThickness, lambdaRatio, lubricationRegime, efficiency]
  );
  saveDatabase();
}

function insertWearProfileSnapshot(conditionId, simTime, profile, avgLambda, avgFilmThickness, dominantRegime, regimeDistribution, efficiency, wearHistory) {
  const timestamp = new Date().toISOString();
  db.run(
    `INSERT INTO wear_profile_snapshots (condition_id, snapshot_timestamp, sim_time, max_depth, avg_depth, std_dev, skewness, kurtosis, wear_rate, accumulated_cycles, avg_lambda, avg_film_thickness, dominant_regime, regime_distribution, efficiency, wear_history_json) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      conditionId,
      timestamp,
      simTime || 0,
      profile.maxDepth || 0,
      profile.avgDepth || 0,
      profile.stdDev || 0,
      profile.skewness || 0,
      profile.kurtosis || 0,
      profile.wearRate || 0,
      profile.accumulatedCycles || 0,
      avgLambda || 0,
      avgFilmThickness || 0,
      dominantRegime || 'mixed',
      JSON.stringify(regimeDistribution || {}),
      efficiency || 0.98,
      JSON.stringify(wearHistory || [])
    ]
  );
  saveDatabase();
}

function insertLifePrediction(conditionId, predictedLife, confidence, wearRateTrend, criticalWearDepth, method) {
  const timestamp = new Date().toISOString();
  db.run(
    `INSERT INTO life_predictions (condition_id, prediction_timestamp, predicted_life_hours, confidence, wear_rate_trend, critical_wear_depth, prediction_method) 
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [conditionId, timestamp, predictedLife, confidence, wearRateTrend, criticalWearDepth, method]
  );
  saveDatabase();
}

function updateConditionDuration(conditionId, duration) {
  db.run(
    'UPDATE operating_conditions SET duration = ? WHERE id = ?',
    [duration, conditionId]
  );
  saveDatabase();
}

function getOperatingConditions(limit) {
  limit = limit || 50;
  const result = db.exec(
    'SELECT * FROM operating_conditions ORDER BY id DESC LIMIT ' + limit
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

function getWearSnapshots(conditionId) {
  const result = db.exec(
    'SELECT * FROM wear_snapshots WHERE condition_id = ' + conditionId + ' ORDER BY sim_time, gear_position'
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

function getWearProfileSnapshots(conditionId) {
  const result = db.exec(
    'SELECT * FROM wear_profile_snapshots WHERE condition_id = ' + conditionId + ' ORDER BY sim_time'
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => {
      if (col === 'regime_distribution' || col === 'wear_history_json') {
        try {
          obj[col] = JSON.parse(row[i]);
        } catch {
          obj[col] = row[i];
        }
      } else {
        obj[col] = row[i];
      }
    });
    return obj;
  });
}

function getAllWearSnapshots() {
  const result = db.exec(
    'SELECT ws.*, oc.rotation_speed, oc.torque, oc.oil_viscosity FROM wear_snapshots ws JOIN operating_conditions oc ON ws.condition_id = oc.id ORDER BY ws.id DESC LIMIT 200'
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

function getLifePredictions(conditionId) {
  const sql = conditionId
    ? 'SELECT * FROM life_predictions WHERE condition_id = ' + conditionId + ' ORDER BY id DESC LIMIT 20'
    : 'SELECT * FROM life_predictions ORDER BY id DESC LIMIT 20';
  const result = db.exec(sql);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

function predictRemainingLife(conditionId, currentWearRate, currentMaxWear, criticalWearDepth) {
  if (currentWearRate <= 0) currentWearRate = 1e-9;
  const remainingWear = Math.max(0, criticalWearDepth - currentMaxWear);
  const remainingLifeHours = remainingWear / currentWearRate / 3600;
  const confidence = currentMaxWear > 0.1 ? 0.9 : 0.6;

  insertLifePrediction(
    conditionId,
    remainingLifeHours,
    confidence,
    currentWearRate,
    criticalWearDepth,
    'linear_extrapolation'
  );

  return {
    remainingLifeHours,
    confidence,
    wearRate: currentWearRate,
    criticalWearDepth,
    currentWear: currentMaxWear
  };
}

module.exports = {
  initDatabase,
  insertOperatingCondition,
  insertWearSnapshot,
  insertWearProfileSnapshot,
  insertLifePrediction,
  updateConditionDuration,
  getOperatingConditions,
  getWearSnapshots,
  getWearProfileSnapshots,
  getAllWearSnapshots,
  getLifePredictions,
  predictRemainingLife
};

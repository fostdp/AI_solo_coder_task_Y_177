const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const db = require('./database');
const simulation = require('./simulation');
const { LifePredictionModel, OilChangeReminder, AnomalyDetection } = require('./predictionService');
const { WearDataReader, WearDataTransformer, RealTimeAnalyzer, runBatchSimulation } = require('./wearDataStream');

const app = express();
const PORT = 3000;

if (!fs.existsSync('data_export')) {
  fs.mkdirSync('data_export', { recursive: true });
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let simState = simulation.initState();
let currentParams = {
  rotationSpeed: 1500,
  torque: 2000,
  oilViscosity: 0.08,
  rmsRoughness: 0.8
};
let isRunning = false;
let simulationInterval = null;
let conditionId = null;
let startTime = 0;

const CRITICAL_WEAR_DEPTH = 100;

app.get('/api/status', (req, res) => {
  res.json({
    running: isRunning,
    params: currentParams,
    state: {
      time: simState.time,
      angularPosition: simState.angularPosition,
      totalWearDepth: simState.totalWearDepth,
      efficiency: simState.efficiency || 0.98,
      accumulatedWear: simState.accumulatedWear,
      avgLambda: simState.avgLambda || 0,
      avgFilmThickness: simState.avgFilmThickness || 0,
      dominantRegime: simState.dominantRegime || 'mixed',
      regimeDistribution: simState.regimeDistribution || {},
      wearProfile: simState.wearProfileParams
    },
    wearDistribution: simulation.getWearDistribution(simState),
    wearHistory: simState.wearHistory.slice(-50)
  });
});

app.post('/api/start', (req, res) => {
  const params = req.body;
  currentParams = {
    rotationSpeed: params.rotationSpeed || 1500,
    torque: params.torque || 2000,
    oilViscosity: params.oilViscosity || 0.08,
    rmsRoughness: params.rmsRoughness || 0.8
  };

  conditionId = db.insertOperatingCondition(
    currentParams.rotationSpeed,
    currentParams.torque,
    currentParams.oilViscosity,
    40,
    currentParams.rmsRoughness
  );
  startTime = Date.now();

  if (!isRunning) {
    isRunning = true;
    simulationInterval = setInterval(() => {
      simulation.stepSimulation(simState, currentParams, 0.016);
    }, 16);
  }

  res.json({ success: true, conditionId });
});

app.post('/api/stop', (req, res) => {
  if (isRunning && simulationInterval) {
    clearInterval(simulationInterval);
    simulationInterval = null;
    isRunning = false;

    const duration = (Date.now() - startTime) / 1000;
    db.updateConditionDuration(conditionId, duration);

    simulation.getWearDistribution(simState).forEach(item => {
      db.insertWearSnapshot(
        conditionId,
        simState.time,
        item.tooth,
        item.wearDepth,
        item.wearRate || 0,
        item.filmPressure,
        item.filmThickness,
        item.lambdaRatio || 0,
        item.lubricationRegime || 'mixed',
        simState.efficiency || 0.98
      );
    });

    db.insertWearProfileSnapshot(
      conditionId,
      simState.time,
      simState.wearProfileParams,
      simState.avgLambda || 0,
      simState.avgFilmThickness || 0,
      simState.dominantRegime || 'mixed',
      simState.regimeDistribution || {},
      simState.efficiency || 0.98,
      simState.wearHistory
    );

    db.predictRemainingLife(
      conditionId,
      simState.wearProfileParams.wearRate,
      simState.totalWearDepth,
      CRITICAL_WEAR_DEPTH
    );
  }

  res.json({ success: true });
});

app.post('/api/reset', (req, res) => {
  if (simulationInterval) {
    clearInterval(simulationInterval);
    simulationInterval = null;
  }
  isRunning = false;
  simState = simulation.initState();
  conditionId = null;

  res.json({ success: true, state: simState });
});

app.post('/api/save-snapshot', (req, res) => {
  const { condId } = req.body;
  const cid = condId || conditionId;

  if (cid) {
    simulation.getWearDistribution(simState).forEach(item => {
      db.insertWearSnapshot(
        cid,
        simState.time,
        item.tooth,
        item.wearDepth,
        item.wearRate || 0,
        item.filmPressure,
        item.filmThickness,
        item.lambdaRatio || 0,
        item.lubricationRegime || 'mixed',
        simState.efficiency || 0.98
      );
    });

    db.insertWearProfileSnapshot(
      cid,
      simState.time,
      simState.wearProfileParams,
      simState.avgLambda || 0,
      simState.avgFilmThickness || 0,
      simState.dominantRegime || 'mixed',
      simState.regimeDistribution || {},
      simState.efficiency || 0.98,
      simState.wearHistory
    );

    res.json({ success: true });
  } else {
    res.json({ success: false, message: 'No active condition' });
  }
});

app.get('/api/conditions', (req, res) => {
  const conditions = db.getOperatingConditions();
  res.json(conditions);
});

app.get('/api/snapshots/:conditionId', (req, res) => {
  const snapshots = db.getWearSnapshots(req.params.conditionId);
  res.json(snapshots);
});

app.get('/api/profile-snapshots/:conditionId', (req, res) => {
  const snapshots = db.getWearProfileSnapshots(req.params.conditionId);
  res.json(snapshots);
});

app.get('/api/all-snapshots', (req, res) => {
  const snapshots = db.getAllWearSnapshots();
  res.json(snapshots);
});

app.get('/api/life-predictions/:conditionId?', (req, res) => {
  const condId = req.params.conditionId ? parseInt(req.params.conditionId) : null;
  const predictions = db.getLifePredictions(condId);
  res.json(predictions);
});

app.post('/api/predict-life', (req, res) => {
  const { condId, wearRate, currentWear, criticalDepth } = req.body;
  const cid = condId || conditionId;
  const rate = wearRate || simState.wearProfileParams.wearRate;
  const wear = currentWear || simState.totalWearDepth;
  const critical = criticalDepth || CRITICAL_WEAR_DEPTH;

  if (cid) {
    const prediction = db.predictRemainingLife(cid, rate, wear, critical);
    res.json({ success: true, prediction });
  } else {
    res.json({ success: false, message: 'No active condition' });
  }
});

app.get('/api/regime-info', (req, res) => {
  res.json({
    regimes: [
      {
        id: 'full_film',
        name: '全膜润滑',
        lambdaRange: 'λ > 3',
        description: '完全弹性流体动压润滑，油膜完全分离接触面',
        wearModifier: '0.01 - 0.05',
        color: '#4caf50'
      },
      {
        id: 'mixed',
        name: '混合润滑',
        lambdaRange: '1.5 < λ ≤ 3',
        description: '部分油膜承载，部分粗糙峰接触',
        wearModifier: '0.05 - 0.3',
        color: '#ffeb3b'
      },
      {
        id: 'boundary',
        name: '边界润滑',
        lambdaRange: '0.5 < λ ≤ 1.5',
        description: '主要依靠边界膜润滑，金属接触较多',
        wearModifier: '0.3 - 1.0',
        color: '#ff9800'
      },
      {
        id: 'dry',
        name: '干摩擦',
        lambdaRange: 'λ ≤ 0.5',
        description: '金属直接接触，严重磨损',
        wearModifier: '1.0',
        color: '#f44336'
      }
    ]
  });
});

app.get('/api/life-prediction', (req, res) => {
  if (simState.wearHistory.length < 20) {
    res.json({
      status: 'insufficient_data',
      message: '需要至少20个历史点才能进行预测',
      requiredPoints: 20,
      currentPoints: simState.wearHistory.length
    });
    return;
  }

  const prediction = LifePredictionModel.predictRemainingLife(
    simState.wearHistory,
    simState.totalWearDepth,
    currentParams
  );

  res.json(prediction);
});

app.get('/api/oil-condition', (req, res) => {
  const operatingHours = simState.time / 3600;
  const avgTemperature = 40 + (simState.efficiency < 0.9 ? 20 : 0);
  const estimatedViscosity = OilChangeReminder.estimateViscosityDegradation(
    currentParams.oilViscosity,
    operatingHours,
    avgTemperature
  );
  const contaminationLevel = Math.min(operatingHours / 20000, 0.2);

  const oilCondition = OilChangeReminder.calculateOilCondition(
    operatingHours,
    estimatedViscosity,
    avgTemperature,
    contaminationLevel
  );

  res.json(oilCondition);
});

app.get('/api/anomaly-detection', (req, res) => {
  const anomalies = [];

  if (simState.wearHistory.length >= 30) {
    const recent = simState.wearHistory.slice(-10);
    const baseline = simState.wearHistory.slice(-30, -10);
    
    const currentWearRate = recent.reduce((a, b) => a + b.wearRate, 0) / recent.length;
    const baselineWearRate = baseline.reduce((a, b) => a + b.wearRate, 0) / baseline.length;
    anomalies.push(...AnomalyDetection.detectWearAnomalies(currentWearRate, baselineWearRate));

    const currentEff = recent.reduce((a, b) => a + b.efficiency, 0) / recent.length;
    const baselineEff = baseline.reduce((a, b) => a + b.efficiency, 0) / baseline.length;
    anomalies.push(...AnomalyDetection.detectEfficiencyAnomalies(currentEff, baselineEff));

    const currentLambda = recent.reduce((a, b) => a + b.avgLambda, 0) / recent.length;
    const baselineLambda = baseline.reduce((a, b) => a + b.avgLambda, 0) / baseline.length;
    anomalies.push(...AnomalyDetection.detectLubricationAnomalies(currentLambda, baselineLambda));
  }

  const alert = AnomalyDetection.generateAlert(anomalies);
  res.json({
    hasAnomalies: anomalies.length > 0,
    alert,
    anomalies,
    wearRate: simState.wearProfileParams.wearRate,
    currentEfficiency: simState.efficiency,
    currentLambda: simState.avgLambda
  });
});

app.post('/api/batch-simulation', async (req, res) => {
  const params = req.body;
  const batchParams = {
    rotationSpeed: params.rotationSpeed || 1500,
    torque: params.torque || 2000,
    oilViscosity: params.oilViscosity || 0.08,
    rmsRoughness: params.rmsRoughness || 0.8
  };
  const totalSteps = params.totalSteps || 1000;
  const batchSize = params.batchSize || 100;

  const cid = db.insertOperatingCondition(
    batchParams.rotationSpeed,
    batchParams.torque,
    batchParams.oilViscosity,
    40,
    batchParams.rmsRoughness
  );

  try {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });

    const reader = new WearDataReader(simulation, batchParams, { totalSteps, batchSize });
    const transformer = new WearDataTransformer({ windowSize: 50 });
    const analyzer = new RealTimeAnalyzer();

    let stepCount = 0;
    analyzer.subscribe((data) => {
      stepCount += data.length;
      const lastItem = data[data.length - 1];
      res.write(`data: ${JSON.stringify({
        progress: (stepCount / totalSteps * 100).toFixed(1),
        step: lastItem.step,
        time: lastItem.time,
        maxWear: lastItem.snapshot.profile.maxDepth,
        wearRate: lastItem.snapshot.profile.wearRate,
        efficiency: lastItem.snapshot.history[lastItem.snapshot.history.length - 1]?.efficiency || 0,
        anomalies: lastItem.analytics.anomalies
      })}\n\n`);
    });

    reader.pipe(transformer).pipe(analyzer).on('finish', () => {
      res.write(`data: ${JSON.stringify({
        complete: true,
        totalSteps: stepCount,
        conditionId: cid
      })}\n\n`);
      res.end();
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/export-csv/:conditionId?', async (req, res) => {
  const condId = req.params.conditionId ? parseInt(req.params.conditionId) : conditionId;
  
  if (!condId) {
    res.status(400).json({ error: 'No condition specified' });
    return;
  }

  const snapshots = db.getWearProfileSnapshots(condId);
  
  if (snapshots.length === 0) {
    res.status(404).json({ error: 'No data found' });
    return;
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="wear_data_${condId}.csv"`);

  const headers = [
    'time', 'max_depth', 'avg_depth', 'wear_rate',
    'avg_lambda', 'efficiency', 'dominant_regime'
  ].join(',');
  res.write(headers + '\n');

  snapshots.forEach(snap => {
    const row = [
      snap.sim_time,
      snap.max_depth,
      snap.avg_depth,
      snap.wear_rate,
      snap.avg_lambda,
      snap.efficiency,
      snap.dominant_regime
    ].join(',');
    res.write(row + '\n');
  });

  res.end();
});

app.get('/api/wear-heatmap', (req, res) => {
  const distribution = simulation.getWearDistribution(simState);
  
  const heatmapData = distribution.map(d => ({
    tooth: d.tooth,
    wearDepth: d.wearDepth,
    wearRate: d.wearRate,
    lambdaRatio: d.lambdaRatio,
    lubricationRegime: d.lubricationRegime,
    filmPressure: d.filmPressure,
    normalizedWear: d.wearDepth / Math.max(...distribution.map(x => x.wearDepth), 1e-9)
  }));

  const stats = {
    maxWear: Math.max(...distribution.map(d => d.wearDepth)),
    minWear: Math.min(...distribution.map(d => d.wearDepth)),
    avgWear: distribution.reduce((a, b) => a + b.wearDepth, 0) / distribution.length,
    stdDev: Math.sqrt(distribution.reduce((a, b) => a + Math.pow(b.wearDepth - 
      (distribution.reduce((c, d) => c + d.wearDepth, 0) / distribution.length), 2), 0) / distribution.length)
  };

  res.json({
    heatmapData,
    stats,
    numTeeth: simulation.CONSTANTS.NUM_TEETH
  });
});

app.get('/api/efficiency-history', (req, res) => {
  const history = simState.wearHistory.slice(-200);
  
  res.json({
    timestamps: history.map(h => h.time),
    efficiency: history.map(h => h.efficiency),
    wearRate: history.map(h => h.wearRate),
    lambda: history.map(h => h.avgLambda),
    totalWear: history.map(h => h.totalWear),
    dominantRegime: history.map(h => h.dominantRegime)
  });
});

db.initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`风力发电机齿轮箱磨损模拟服务器已启动: http://localhost:${PORT}`);
    console.log(`数据导出目录: ${path.join(__dirname, 'data_export')}`);
  });
}).catch(err => {
  console.error('数据库初始化失败:', err);
});

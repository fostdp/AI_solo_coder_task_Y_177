const { Transform, Writable, Readable, pipeline } = require('stream');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const pipelineAsync = promisify(pipeline);

class WearDataReader extends Readable {
  constructor(simulation, params, options = {}) {
    super({ objectMode: true, ...options });
    this.simulation = simulation;
    this.params = params;
    this.state = simulation.initState();
    this.dt = options.dt || 0.016;
    this.totalSteps = options.totalSteps || 10000;
    this.currentStep = 0;
    this.batchSize = options.batchSize || 100;
  }

  _read() {
    if (this.currentStep >= this.totalSteps) {
      this.push(null);
      return;
    }

    const batch = [];
    for (let i = 0; i < this.batchSize && this.currentStep < this.totalSteps; i++) {
      this.state = this.simulation.stepSimulation(this.state, this.params, this.dt);
      batch.push({
        step: this.currentStep,
        time: this.state.time,
        snapshot: this.simulation.getSerializableSnapshot(this.state)
      });
      this.currentStep++;
    }

    this.push(batch);
  }
}

class WearDataTransformer extends Transform {
  constructor(options = {}) {
    super({ objectMode: true, ...options });
    this.windowSize = options.windowSize || 50;
    this.movingWindow = [];
    this.stats = {
      totalSteps: 0,
      maxWear: 0,
      avgWearSum: 0,
      lambdaHistory: [],
      efficiencyHistory: []
    };
  }

  _transform(batch, encoding, callback) {
    const processedBatch = batch.map(item => {
      const { snapshot } = item;
      
      this.movingWindow.push(snapshot);
      if (this.movingWindow.length > this.windowSize) {
        this.movingWindow.shift();
      }

      const wearTrend = this.calculateWearTrend();
      const efficiencyTrend = this.calculateEfficiencyTrend();
      const lambdaTrend = this.calculateLambdaTrend();
      const anomalies = this.detectAnomalies(snapshot);

      this.stats.totalSteps++;
      this.stats.maxWear = Math.max(this.stats.maxWear, snapshot.profile.maxDepth);
      this.stats.avgWearSum += snapshot.profile.avgDepth;
      this.stats.lambdaHistory.push(snapshot.history[snapshot.history.length - 1]?.avgLambda || 0);
      this.stats.efficiencyHistory.push(snapshot.history[snapshot.history.length - 1]?.efficiency || 0);

      return {
        ...item,
        analytics: {
          wearTrend,
          efficiencyTrend,
          lambdaTrend,
          anomalies,
          movingAvgWear: this.stats.avgWearSum / this.stats.totalSteps,
          cumulativeWear: this.stats.maxWear
        }
      };
    });

    callback(null, processedBatch);
  }

  calculateWearTrend() {
    if (this.movingWindow.length < 2) return 'stable';
    
    const recent = this.movingWindow.slice(-10);
    const older = this.movingWindow.slice(-20, -10);
    
    if (recent.length < 5 || older.length < 5) return 'stable';

    const recentRate = recent.reduce((a, b) => a + b.profile.wearRate, 0) / recent.length;
    const olderRate = older.reduce((a, b) => a + b.profile.wearRate, 0) / older.length;
    
    if (recentRate > olderRate * 1.3) return 'accelerating';
    if (recentRate < olderRate * 0.7) return 'decelerating';
    return 'stable';
  }

  calculateEfficiencyTrend() {
    if (this.movingWindow.length < 10) return 0;
    
    const recent = this.movingWindow.slice(-10);
    const older = this.movingWindow.slice(-20, -10);
    
    if (recent.length < 5 || older.length < 5) return 0;

    const recentEff = recent.reduce((a, b) => a + (b.history[b.history.length - 1]?.efficiency || 0), 0) / recent.length;
    const olderEff = older.reduce((a, b) => a + (b.history[b.history.length - 1]?.efficiency || 0), 0) / older.length;
    
    return ((recentEff - olderEff) / olderEff) * 100;
  }

  calculateLambdaTrend() {
    if (this.stats.lambdaHistory.length < 20) return 0;
    
    const recent = this.stats.lambdaHistory.slice(-10);
    const older = this.stats.lambdaHistory.slice(-20, -10);
    
    const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const olderAvg = older.reduce((a, b) => a + b, 0) / older.length;
    
    return ((recentAvg - olderAvg) / olderAvg) * 100;
  }

  detectAnomalies(snapshot) {
    const anomalies = [];
    const { profile, distribution } = snapshot;

    if (profile.coefficientOfVariation > 0.5) {
      anomalies.push({
        type: 'wear_unevenness',
        severity: 'warning',
        message: '磨损分布不均匀，可能出现偏载',
        value: profile.coefficientOfVariation
      });
    }

    distribution.forEach(d => {
      if (d.lambdaRatio < 0.3) {
        anomalies.push({
          type: 'critical_lubrication',
          severity: 'critical',
          message: `齿${d.tooth}出现干摩擦`,
          tooth: d.tooth,
          lambda: d.lambdaRatio
        });
      }
    });

    if (profile.wearRate > 1e-4) {
      anomalies.push({
        type: 'high_wear_rate',
        severity: 'warning',
        message: '磨损率过高',
        value: profile.wearRate
      });
    }

    return anomalies;
  }

  _flush(callback) {
    this.push({
      type: 'summary',
      stats: {
        ...this.stats,
        avgWear: this.stats.avgWearSum / Math.max(this.stats.totalSteps, 1)
      }
    });
    callback();
  }
}

class DatabaseWriter extends Writable {
  constructor(db, conditionId, options = {}) {
    super({ objectMode: true, ...options });
    this.db = db;
    this.conditionId = conditionId;
    this.batchBuffer = [];
    this.batchSize = options.batchSize || 50;
    this.totalWritten = 0;
  }

  async _write(chunk, encoding, callback) {
    if (chunk.type === 'summary') {
      await this.flushBatch();
      callback();
      return;
    }

    this.batchBuffer.push(...chunk);
    
    if (this.batchBuffer.length >= this.batchSize) {
      await this.flushBatch();
    }
    
    callback();
  }

  async _final(callback) {
    await this.flushBatch();
    callback();
  }

  async flushBatch() {
    if (this.batchBuffer.length === 0) return;

    const batch = this.batchBuffer;
    this.batchBuffer = [];

    for (const item of batch) {
      try {
        await this.db.insertWearProfileSnapshot(
          this.conditionId,
          item.time,
          item.snapshot.profile,
          item.snapshot.distribution,
          item.snapshot.history,
          item.analytics
        );
        this.totalWritten++;
      } catch (err) {
        console.error('写入快照失败:', err);
      }
    }
  }
}

class CsvExporter extends Writable {
  constructor(filePath, options = {}) {
    super({ objectMode: true, ...options });
    this.filePath = filePath;
    this.headerWritten = false;
    this.stream = null;
  }

  _construct(callback) {
    this.stream = fs.createWriteStream(this.filePath);
    callback();
  }

  _write(chunk, encoding, callback) {
    if (chunk.type === 'summary') {
      callback();
      return;
    }

    if (!this.headerWritten) {
      const headers = [
        'step', 'time', 'maxWear', 'avgWear', 'wearRate',
        'avgLambda', 'efficiency', 'dominantRegime',
        'wearTrend', 'efficiencyTrend_pct', 'anomalyCount'
      ].join(',');
      this.stream.write(headers + '\n');
      this.headerWritten = true;
    }

    for (const item of chunk) {
      const row = [
        item.step,
        item.time.toFixed(4),
        item.snapshot.profile.maxDepth.toExponential(4),
        item.snapshot.profile.avgDepth.toExponential(4),
        item.snapshot.profile.wearRate.toExponential(4),
        item.snapshot.history[item.snapshot.history.length - 1]?.avgLambda?.toFixed(4) || 0,
        item.snapshot.history[item.snapshot.history.length - 1]?.efficiency?.toFixed(4) || 0,
        item.snapshot.history[item.snapshot.history.length - 1]?.dominantRegime || 'unknown',
        item.analytics.wearTrend,
        item.analytics.efficiencyTrend.toFixed(2),
        item.analytics.anomalies.length
      ].join(',');
      this.stream.write(row + '\n');
    }

    callback();
  }

  _final(callback) {
    this.stream.end();
    callback();
  }
}

class RealTimeAnalyzer extends Transform {
  constructor(options = {}) {
    super({ objectMode: true, ...options });
    this.subscribers = [];
  }

  subscribe(callback) {
    this.subscribers.push(callback);
  }

  _transform(batch, encoding, callback) {
    batch.forEach(item => {
      this.subscribers.forEach(cb => cb(item));
    });
    callback(null, batch);
  }
}

async function runBatchSimulation(simulation, params, db, conditionId, outputDir, options = {}) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const csvPath = path.join(outputDir, `wear_data_${timestamp}.csv`);

  const reader = new WearDataReader(simulation, params, options);
  const transformer = new WearDataTransformer(options);
  const dbWriter = new DatabaseWriter(db, conditionId, options);
  const csvExporter = new CsvExporter(csvPath, options);

  console.log(`开始批量模拟: ${options.totalSteps || 10000} 步`);
  console.log(`CSV输出: ${csvPath}`);

  const startTime = Date.now();
  
  await pipelineAsync(
    reader,
    transformer,
    dbWriter,
    csvExporter
  );

  const elapsed = (Date.now() - startTime) / 1000;
  console.log(`批量模拟完成，耗时: ${elapsed.toFixed(2)}秒`);
  console.log(`数据库写入: ${dbWriter.totalWritten} 条`);

  return {
    csvPath,
    elapsed,
    totalRecords: dbWriter.totalWritten
  };
}

module.exports = {
  WearDataReader,
  WearDataTransformer,
  DatabaseWriter,
  CsvExporter,
  RealTimeAnalyzer,
  runBatchSimulation
};

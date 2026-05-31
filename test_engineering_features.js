const { LifePredictionModel, OilChangeReminder, AnomalyDetection } = require('./predictionService');
const { WearDataReader, WearDataTransformer, CsvExporter } = require('./wearDataStream');
const simulation = require('./simulation');
const fs = require('fs');
const path = require('path');

console.log('========================================');
console.log('⚙️  工程化功能验证测试');
console.log('========================================\n');

let allPassed = true;

function runTest(name, testFn) {
  try {
    testFn();
    console.log(`✅ ${name}`);
  } catch (error) {
    console.log(`❌ ${name}`);
    console.log(`   错误: ${error.message}`);
    allPassed = false;
  }
}

console.log('1. 剩余寿命预测模块测试');
console.log('------------------------');

runTest('寿命预测模块加载', () => {
  if (!LifePredictionModel) throw new Error('模块未加载');
  if (typeof LifePredictionModel.predictRemainingLife !== 'function') 
    throw new Error('predictRemainingLife方法不存在');
});

runTest('数据不足时返回insufficient_data', () => {
  const result = LifePredictionModel.predictRemainingLife([], 0, {});
  if (result.status !== 'insufficient_data') 
    throw new Error(`预期insufficient_data，实际${result.status}`);
});

runTest('正常数据预测返回有效结果', () => {
  const history = [];
  for (let i = 0; i < 50; i++) {
    history.push({
      time: i * 10,
      totalWear: i * 0.1,
      wearRate: 0.01
    });
  }
  const result = LifePredictionModel.predictRemainingLife(history, 5, { rotationSpeed: 1500 });
  if (!result.remainingHours) throw new Error('未返回剩余寿命');
  if (!result.confidence) throw new Error('未返回置信度');
  if (!result.recommendations) throw new Error('未返回维护建议');
});

runTest('磨损率平滑计算', () => {
  const history = [];
  for (let i = 0; i < 30; i++) {
    history.push({
      time: i,
      totalWear: i * 0.05
    });
  }
  const rate = LifePredictionModel.calculateSmoothedWearRate(history);
  if (rate <= 0 || rate > 1) throw new Error(`磨损率计算异常: ${rate}`);
});

console.log('\n2. 换油提醒模块测试');
console.log('------------------------');

runTest('换油提醒模块加载', () => {
  if (!OilChangeReminder) throw new Error('模块未加载');
  if (typeof OilChangeReminder.calculateOilCondition !== 'function') 
    throw new Error('calculateOilCondition方法不存在');
});

runTest('新油状态返回normal', () => {
  const result = OilChangeReminder.calculateOilCondition(100, 0.08, 40, 0);
  if (result.status !== 'normal') 
    throw new Error(`预期normal，实际${result.status}`);
  if (parseFloat(result.healthScore) < 90) 
    throw new Error(`健康度应该大于90%，实际${result.healthScore}%`);
});

runTest('临界状态返回critical', () => {
  const result = OilChangeReminder.calculateOilCondition(7800, 0.035, 50, 0.2);
  if (result.status !== 'critical') 
    throw new Error(`预期critical，实际${result.status}`);
});

runTest('粘度降解估算', () => {
  const degraded = OilChangeReminder.estimateViscosityDegradation(0.08, 5000, 60);
  if (degraded >= 0.08) throw new Error('粘度应该下降');
  if (degraded <= 0.02) throw new Error('粘度下降过多');
});

console.log('\n3. 异常检测模块测试');
console.log('------------------------');

runTest('异常检测模块加载', () => {
  if (!AnomalyDetection) throw new Error('模块未加载');
});

runTest('正常数据无异常', () => {
  const anomalies = AnomalyDetection.detectWearAnomalies(1e-7, 8e-8);
  if (anomalies.length !== 0) throw new Error('正常数据不应检测到异常');
});

runTest('磨损率突增检测', () => {
  const anomalies = AnomalyDetection.detectWearAnomalies(1e-5, 1e-7);
  if (anomalies.length === 0) throw new Error('磨损率突增未被检测到');
  if (anomalies[0].severity !== 'critical') throw new Error('突增应为严重异常');
});

runTest('效率下降检测', () => {
  const anomalies = AnomalyDetection.detectEfficiencyAnomalies(0.85, 0.95);
  if (anomalies.length === 0) throw new Error('效率下降未被检测到');
});

runTest('生成告警', () => {
  const alert = AnomalyDetection.generateAlert([
    { type: 'test', severity: 'critical', message: '测试' }
  ]);
  if (!alert) throw new Error('未生成告警');
  if (alert.level !== 'critical') throw new Error('告警级别应为critical');
});

console.log('\n4. 数据流处理模块测试');
console.log('------------------------');

runTest('WearDataReader创建', () => {
  const reader = new WearDataReader(simulation, {
    rotationSpeed: 1500,
    torque: 2000,
    oilViscosity: 0.08,
    rmsRoughness: 0.8
  }, { totalSteps: 10, batchSize: 5 });
  if (!reader) throw new Error('创建失败');
});

runTest('WearDataTransformer创建', () => {
  const transformer = new WearDataTransformer({ windowSize: 10 });
  if (!transformer) throw new Error('创建失败');
});

runTest('磨损趋势计算', () => {
  const transformer = new WearDataTransformer({ windowSize: 30 });
  
  for (let i = 0; i < 30; i++) {
    const snapshot = {
      profile: {
        wearRate: 1e-7 * (1 + i * 0.02),
        maxDepth: i * 1e-5,
        avgDepth: i * 8e-6
      },
      history: [{ efficiency: 0.98, avgLambda: 2.5 }]
    };
    transformer.movingWindow.push(snapshot);
    transformer.stats.totalSteps++;
  }
  
  const trend = transformer.calculateWearTrend();
  if (trend !== 'accelerating') throw new Error(`预期accelerating，实际${trend}`);
});

runTest('异常检测在流处理中工作', () => {
  const transformer = new WearDataTransformer();
  const snapshot = {
    profile: {
      coefficientOfVariation: 0.8,
      wearRate: 2e-4
    },
    distribution: [{ lambdaRatio: 0.2 }]
  };
  const anomalies = transformer.detectAnomalies(snapshot);
  if (anomalies.length < 2) throw new Error('应检测到至少2个异常');
});

console.log('\n5. CSV导出测试');
console.log('------------------------');

runTest('CsvExporter创建和写入', (done) => {
  const testCsvPath = path.join(__dirname, 'data_export', 'test_export.csv');
  
  if (!fs.existsSync(path.dirname(testCsvPath))) {
    fs.mkdirSync(path.dirname(testCsvPath), { recursive: true });
  }
  
  const exporter = new CsvExporter(testCsvPath);
  
  const testData = [[
    {
      step: 0,
      time: 0.016,
      snapshot: {
        profile: { maxDepth: 1e-7, avgDepth: 8e-8, wearRate: 1e-7 },
        history: [{ efficiency: 0.98, avgLambda: 2.5, dominantRegime: 'mixed' }]
      },
      analytics: { wearTrend: 'stable', efficiencyTrend: 0, anomalies: [] }
    }
  ]];
  
  exporter._write(testData[0], null, () => {});
  exporter._final(() => {});
  
  if (!fs.existsSync(testCsvPath)) throw new Error('CSV文件未创建');
  
  const content = fs.readFileSync(testCsvPath, 'utf-8');
  if (!content.includes('step')) throw new Error('CSV缺少表头');
  if (!content.includes('efficiency')) throw new Error('CSV缺少efficiency列');
  
  fs.unlinkSync(testCsvPath);
});

console.log('\n6. 综合集成测试');
console.log('------------------------');

runTest('预测-换油-异常端到端流程', () => {
  const wearHistory = [];
  for (let i = 0; i < 100; i++) {
    wearHistory.push({
      time: i * 100,
      totalWear: i * 0.05 + Math.random() * 0.01,
      wearRate: 0.0005,
      efficiency: 0.97 - i * 0.0001,
      avgLambda: 2.5 - i * 0.005
    });
  }

  const lifePred = LifePredictionModel.predictRemainingLife(wearHistory, 5, { rotationSpeed: 1500 });
  const oilCond = OilChangeReminder.calculateOilCondition(2500, 0.07, 45, 0.08);
  const anomalies = [];
  
  const wearAnomalies = AnomalyDetection.detectWearAnomalies(
    wearHistory[99].wearRate,
    wearHistory[49].wearRate
  );
  const effAnomalies = AnomalyDetection.detectEfficiencyAnomalies(
    wearHistory[99].efficiency,
    wearHistory[0].efficiency
  );
  anomalies.push(...wearAnomalies, ...effAnomalies);

  if (!lifePred || !oilCond) throw new Error('端到端流程失败');
  
  console.log(`   - 剩余寿命: ${lifePred.remainingHours}小时`);
  console.log(`   - 油液健康: ${oilCond.healthScore}%`);
  console.log(`   - 异常数量: ${anomalies.length}`);
});

console.log('\n========================================');
if (allPassed) {
  console.log('🎉 所有工程化功能测试通过！');
} else {
  console.log('⚠️  部分测试失败，请检查');
}
console.log('========================================\n');

console.log('📁 创建的工程化模块:');
console.log('   - predictionService.js: 寿命预测 + 换油提醒 + 异常检测');
console.log('   - wearDataStream.js: Node.js Stream大数据处理');
console.log('   - heatmap.js: 齿面磨损热力图');
console.log('   - charts.js: 效率与磨损趋势曲线');
console.log('');
console.log('🌐 新增API接口:');
console.log('   - GET /api/life-prediction: 剩余寿命预测');
console.log('   - GET /api/oil-condition: 润滑油状态评估');
console.log('   - GET /api/anomaly-detection: 实时异常检测');
console.log('   - POST /api/batch-simulation: 批量模拟(Stream)');
console.log('   - GET /api/export-csv/: CSV导出');
console.log('   - GET /api/wear-heatmap: 磨损热力图数据');
console.log('   - GET /api/efficiency-history: 效率历史数据');
console.log('');
console.log('🚀 工程化落地完成！');

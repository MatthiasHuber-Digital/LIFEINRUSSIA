'use strict';

const {randomBytes}=require('node:crypto');

async function openAnalyticsStore(pool,legacy){
  const client=await pool.connect();
  let salt;
  try{
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS analytics_metadata (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        salt text NOT NULL
      );
      CREATE TABLE IF NOT EXISTS analytics_visits (
        visit_day date NOT NULL,
        section text NOT NULL,
        visitor text NOT NULL,
        PRIMARY KEY (visit_day,section,visitor)
      );
    `);
    const existing=await client.query('SELECT salt FROM analytics_metadata WHERE singleton');
    salt=existing.rows[0]?.salt;
    if(!salt){
      if(legacy&&(legacy.version!==1||!legacy.salt||!legacy.days))throw new Error('Invalid legacy analytics data.');
      salt=legacy?.salt||randomBytes(32).toString('hex');
      await client.query('INSERT INTO analytics_metadata(salt) VALUES ($1)',[salt]);
      for(const [day,entry] of Object.entries(legacy?.days||{})){
        const sections={...entry.sections,site:entry.visitors};
        for(const [section,visitors] of Object.entries(sections)){
          await client.query(
            'INSERT INTO analytics_visits SELECT $1::date,$2,unnest($3::text[]) ON CONFLICT DO NOTHING',
            [day,section,visitors]);
        }
      }
    }
    await client.query('COMMIT');
  }catch(error){
    await client.query('ROLLBACK');
    throw error;
  }finally{client.release();}

  return {
    salt,
    async visit(day,section,visitor){
      const sections=section==='site'?['site']:['site',section];
      await pool.query('INSERT INTO analytics_visits SELECT $1::date,unnest($2::text[]),$3 ON CONFLICT DO NOTHING',[day,sections,visitor]);
    },
    async earliest(today){
      const {rows}=await pool.query("SELECT to_char(min(visit_day),'YYYY-MM-DD') AS day FROM analytics_visits WHERE visit_day <= $1",[today]);
      return rows[0]?.day||today;
    },
    async counts(from,to){
      const {rows}=await pool.query(
        "SELECT to_char(visit_day,'YYYY-MM-DD') AS day,section,count(*)::int AS count FROM analytics_visits WHERE visit_day BETWEEN $1 AND $2 GROUP BY visit_day,section",
        [from,to]);
      const days=new Map();
      for(const {day,section,count} of rows){
        if(!days.has(day))days.set(day,new Map());
        days.get(day).set(section,count);
      }
      return days;
    }
  };
}

module.exports={openAnalyticsStore};

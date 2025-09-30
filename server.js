const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const bodyParser = require('body-parser');
const webPush = require('web-push');

const app = express();
const port = 3000;

// Configura conexión a MySQL
const dbConfig = {
  host: 'localhost',
  user: 'root',
  password: '1234',
  database: 'blogdb'
};

// Configura VAPID
const vapidKeys = {
  publicKey: 'BI7jVBSxAoHL6FG_3_wPD_hiVEarq3f29D9IkeJ4wm3grt31926a_BtE5hfbE0grYDgCkaFrjgo79ZJfHicVyH4',
  privateKey: 'SELioPQ9D-oXznffPZcJnggzAq_WHK8IAhrzXirpQlk'
};

webPush.setVapidDetails(
  'mailto:litzi@uteq.edu.mx',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

// Middleware
app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// Log para depurar tamaño del payload
app.use((req, res, next) => {
  if (req.body && req.method === 'POST') {
    const payloadSize = JSON.stringify(req.body).length / 1024 / 1024;
    console.log(`Tamaño del payload en ${req.path}: ${payloadSize.toFixed(2)} MB`);
  }
  next();
});

// Conexión a MySQL
async function connectToDb() {
  try {
    const connection = await mysql.createConnection(dbConfig);
    console.log('Conectado a MySQL');
    return connection;
  } catch (error) {
    console.error('Error conectando a MySQL:', error);
    throw error;
  }
}

// Crear tablas si no existen
async function createTables() {
  const connection = await connectToDb();
  try {
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS posts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        body TEXT NOT NULL,
        image TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        post_id INT,
        content TEXT NOT NULL,
        image TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
      )
    `);
    console.log('Tablas creadas o verificadas');
  } catch (error) {
    console.error('Error creando tablas:', error);
    throw error;
  } finally {
    await connection.end();
  }
}

// Rutas para Posts
app.get('/api/posts', async (req, res) => {
  try {
    const connection = await connectToDb();
    const [posts] = await connection.execute('SELECT * FROM posts ORDER BY created_at DESC LIMIT 10');
    for (let post of posts) {
      const [comments] = await connection.execute('SELECT * FROM comments WHERE post_id = ? ORDER BY created_at DESC', [post.id]);
      post.comments = comments;
    }
    await connection.end();
    console.log('Posts enviados:', posts);
    res.json(posts);
  } catch (error) {
    console.error('Error en GET /api/posts:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/posts', async (req, res) => {
  try {
    const { title, body, image } = req.body;
    if (!title || !body) {
      throw new Error('Faltan campos requeridos: title o body');
    }
    const connection = await connectToDb();
    const [result] = await connection.execute(
      'INSERT INTO posts (title, body, image, created_at) VALUES (?, ?, ?, NOW())',
      [title, body, image || null]
    );
    const newPost = {
      id: result.insertId,
      title,
      body,
      image: image || null,
      created_at: new Date().toISOString(),
      comments: []
    };
    await connection.end();
    console.log('Post creado:', newPost);
    res.status(201).json(newPost);

    // Enviar notificación push
    const payload = JSON.stringify({ title: 'Nueva Publicación', body: `¡Nueva entrada: ${title}!` });
    subscriptions.forEach(sub => webPush.sendNotification(sub, payload).catch(error => {
      console.error('Error enviando notificación:', error);
    }));
  } catch (error) {
    console.error('Error en POST /api/posts:', error);
    res.status(400).json({ error: error.message });
  }
});

app.put('/api/posts/:id', async (req, res) => {
  try {
    const { title, body, image } = req.body;
    if (!title || !body) {
      throw new Error('Faltan campos requeridos: title o body');
    }
    const connection = await connectToDb();
    await connection.execute(
      'UPDATE posts SET title = ?, body = ?, image = ? WHERE id = ?',
      [title, body, image || null, req.params.id]
    );
    const [updatedPost] = await connection.execute(
      'SELECT * FROM posts WHERE id = ?',
      [req.params.id]
    );
    updatedPost[0].comments = [];
    await connection.end();
    console.log('Post actualizado:', updatedPost[0]);
    res.json(updatedPost[0]);
  } catch (error) {
    console.error('Error en PUT /api/posts:', error);
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/posts/:id', async (req, res) => {
  try {
    const connection = await connectToDb();
    await connection.execute('DELETE FROM posts WHERE id = ?', [req.params.id]);
    await connection.end();
    console.log('Post eliminado:', req.params.id);
    res.json({ message: 'Post eliminado' });
  } catch (error) {
    console.error('Error en DELETE /api/posts:', error);
    res.status(500).json({ error: error.message });
  }
});

// Rutas para Comentarios
app.get('/api/comments/:post_id', async (req, res) => {
  try {
    const connection = await connectToDb();
    const [comments] = await connection.execute('SELECT * FROM comments WHERE post_id = ? ORDER BY created_at DESC', [req.params.post_id]);
    await connection.end();
    console.log('Comentarios enviados para post_id:', req.params.post_id);
    res.json(comments);
  } catch (error) {
    console.error('Error en GET /api/comments:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/comments', async (req, res) => {
  try {
    const { post_id, content, image } = req.body;
    if (!post_id || !content) {
      throw new Error('Faltan campos requeridos: post_id o content');
    }
    const connection = await connectToDb();
    const [result] = await connection.execute(
      'INSERT INTO comments (post_id, content, image, created_at) VALUES (?, ?, ?, NOW())',
      [post_id, content, image || null]
    );
    const [newComment] = await connection.execute(
      'SELECT * FROM comments WHERE id = ?',
      [result.insertId]
    );
    await connection.end();
    console.log('Comentario creado:', newComment[0]);
    res.status(201).json(newComment[0]);

    // Notificación push para nuevo comentario
    const payload = JSON.stringify({ title: 'Nuevo Comentario', body: `¡Nuevo comentario en el post ${post_id}!` });
    subscriptions.forEach(sub => webPush.sendNotification(sub, payload).catch(error => {
      console.error('Error enviando notificación:', error);
    }));
  } catch (error) {
    console.error('Error en POST /api/comments:', error);
    res.status(400).json({ error: error.message });
  }
});

/*
// Rutas de notificaciones
let subscriptions = [];

app.post('/subscribe', (req, res) => {
  const subscription = req.body;
  subscriptions.push(subscription);
  console.log('Suscripciones actuales:', subscriptions.length);
  res.status(201).json({ message: 'Suscripción recibida' });
});


app.post('/send-notification', (req, res) => {
  const payload = JSON.stringify({
    title: 'PatoPost',
    body: '¡Nueva publicación disponible en PatoPost!'
  });
  subscriptions.forEach(subscription => {
    webPush.sendNotification(subscription, payload).catch(error => {
      console.error('Error enviando notificación:', error);
    });
  });
  res.status(200).json({ message: 'Notificaciones enviadas' });
}); */

// Iniciar servidor
async function startServer() {
  try {
    await createTables();
    app.listen(port, () => {
      console.log(`Servidor backend en http://localhost:${port}`);
    });
  } catch (error) {
    console.error('Error iniciando servidor:', error);
  }
}

startServer();
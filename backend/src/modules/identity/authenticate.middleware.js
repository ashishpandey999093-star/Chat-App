export function authenticate(sessions) {
  return (req, _res, next) => {
    const authorization = req.get('Authorization') || '';
    const token = /^Bearer (\S+)$/.exec(authorization)?.[1];
    req.auth = sessions.verify(token);
    next();
  };
}

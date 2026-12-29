const usersService = require('../services/users');

function postUser(body) {
  return usersService.createUser(body);
}

function getUser(id) {
  return usersService.getUserById(id);
}

module.exports = { postUser, getUser };
